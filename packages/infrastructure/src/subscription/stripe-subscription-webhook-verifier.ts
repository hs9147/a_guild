import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import type {
  SubscriptionLimits,
  SubscriptionPlan,
  SubscriptionProviderWebhookRequest,
  SubscriptionStatus,
} from "@artist-guild/contracts";
import {
  DomainForbiddenError,
  DomainValidationError,
  type SubscriptionProviderWebhookVerifier,
  type VerifySubscriptionProviderWebhookInput,
} from "@artist-guild/domain";

import type { LicenseSignatureSecretSource } from "../license-signature/hmac-license-signature-webhook-verifier.js";
import type { RuntimeSecretResolver } from "../secrets/runtime-secret-resolver.js";
import { canonicalSubscriptionWebhookJson } from "./hmac-subscription-webhook-verifier.js";

export interface StripeSubscriptionPricePlan {
  limits: SubscriptionLimits;
  plan: Exclude<SubscriptionPlan, "free">;
}

export interface StripeSubscriptionWebhookVerifierOptions {
  clock?: { now(): Date };
  expectedLivemode: boolean;
  maximumAgeSeconds?: number;
  verificationSecrets?: readonly (string | Uint8Array)[];
  workspaceMetadataKey?: string;
}

const SUPPORTED_EVENTS = new Set([
  "customer.subscription.created",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.pending_update_applied",
  "customer.subscription.resumed",
  "customer.subscription.updated",
]);

export class StripeSubscriptionWebhookVerifier
  implements SubscriptionProviderWebhookVerifier
{
  private readonly clock: { now(): Date };
  private readonly maximumAgeSeconds: number;
  private readonly pricePlans: ReadonlyMap<string, StripeSubscriptionPricePlan>;
  private readonly secrets: Uint8Array[];
  private readonly workspaceMetadataKey: string;

  constructor(
    private readonly providerId: string,
    activeSecret: string | Uint8Array,
    pricePlans: Readonly<Record<string, StripeSubscriptionPricePlan>>,
    private readonly options: StripeSubscriptionWebhookVerifierOptions,
  ) {
    this.providerId = requiredText(providerId, 100, "Stripe 공급자 ID");
    this.secrets = [activeSecret, ...(options.verificationSecrets ?? [])].map(
      (value) => secretBytes(value),
    );
    this.clock = options.clock ?? { now: () => new Date() };
    this.maximumAgeSeconds = integerInRange(
      options.maximumAgeSeconds ?? 300,
      1,
      86_400,
      "Stripe webhook 최대 수명",
    );
    this.workspaceMetadataKey = requiredText(
      options.workspaceMetadataKey ?? "artist_guild_workspace_id",
      100,
      "Stripe workspace metadata key",
    );
    const entries = Object.entries(pricePlans);
    if (entries.length < 1 || entries.length > 1_000) {
      throw new Error("Stripe price mapping은 1개 이상 1000개 이하여야 합니다.");
    }
    this.pricePlans = new Map(
      entries.map(([priceId, configuration]) => [
        requiredText(priceId, 500, "Stripe price ID"),
        normalizePricePlan(configuration),
      ]),
    );
  }

  async verify(input: VerifySubscriptionProviderWebhookInput) {
    try {
      if (input.provider !== this.providerId) {
        throw new Error("provider mismatch");
      }
      const rawPayload = input.rawPayload;
      if (
        !rawPayload ||
        rawPayload.byteLength < 2 ||
        rawPayload.byteLength > 1024 * 1024
      ) {
        throw new Error("raw payload required");
      }
      const { signatures, timestamp } = stripeSignature(input.signature);
      const nowSeconds = Math.floor(this.clock.now().getTime() / 1_000);
      if (
        !Number.isSafeInteger(nowSeconds) ||
        Math.abs(nowSeconds - timestamp) > this.maximumAgeSeconds
      ) {
        throw new Error("signature timestamp expired");
      }
      const signedPayload = Buffer.concat([
        Buffer.from(`${timestamp}.`, "utf8"),
        Buffer.from(rawPayload),
      ]);
      const valid = this.secrets.some((secret) => {
        const expected = createHmac("sha256", secret)
          .update(signedPayload)
          .digest();
        return signatures.some(
          (signature) =>
            signature.byteLength === expected.byteLength &&
            timingSafeEqual(signature, expected),
        );
      });
      if (!valid) throw new Error("signature mismatch");

      const rawJson = new TextDecoder("utf-8", { fatal: true }).decode(
        rawPayload,
      );
      const payload: unknown = JSON.parse(rawJson);
      if (
        canonicalSubscriptionWebhookJson(payload) !==
        canonicalSubscriptionWebhookJson(input.payload)
      ) {
        throw new Error("parsed payload mismatch");
      }
      const payloadSha256 = createHash("sha256")
        .update(rawPayload)
        .digest("hex");
      const event = requiredRecord(payload, "Stripe event");
      const eventType = requiredText(
        event.type,
        200,
        "Stripe event type",
      );
      if (!SUPPORTED_EVENTS.has(eventType)) {
        return { ignored: true, payloadSha256 };
      }
      return {
        normalizedPayload: this.normalizeEvent(event, eventType),
        payloadSha256,
      };
    } catch (error) {
      if (error instanceof DomainValidationError) throw error;
      throw new DomainForbiddenError(
        "Stripe 구독 webhook 인증 정보가 올바르지 않습니다.",
      );
    }
  }

  private normalizeEvent(
    event: Record<string, unknown>,
    eventType: string,
  ): SubscriptionProviderWebhookRequest {
    if (event.object !== "event") {
      throw new DomainValidationError("Stripe event object가 올바르지 않습니다.");
    }
    if (event.livemode !== this.options.expectedLivemode) {
      throw new DomainValidationError(
        "Stripe webhook livemode가 실행 환경과 일치하지 않습니다.",
      );
    }
    const createdSeconds = integerInRange(
      event.created,
      1,
      9_999_999_999,
      "Stripe event 생성 시각",
    );
    const data = requiredRecord(event.data, "Stripe event data");
    const subscription = requiredRecord(
      data.object,
      "Stripe subscription",
    );
    if (subscription.object !== "subscription") {
      throw new DomainValidationError(
        "Stripe subscription object가 올바르지 않습니다.",
      );
    }
    const metadata = requiredRecord(
      subscription.metadata,
      "Stripe subscription metadata",
    );
    const workspaceId = requiredText(
      metadata[this.workspaceMetadataKey],
      200,
      "Stripe workspace metadata",
    );
    const items = requiredRecord(
      subscription.items,
      "Stripe subscription items",
    );
    if (!Array.isArray(items.data) || items.data.length < 1 || items.data.length > 100) {
      throw new DomainValidationError(
        "Stripe subscription item 구성이 올바르지 않습니다.",
      );
    }
    let selected: StripeSubscriptionPricePlan | undefined;
    for (const rawItem of items.data) {
      const item = requiredRecord(rawItem, "Stripe subscription item");
      const price = requiredRecord(item.price, "Stripe subscription price");
      const priceId = requiredText(price.id, 500, "Stripe price ID");
      const mapped = this.pricePlans.get(priceId);
      if (!mapped) {
        throw new DomainValidationError(
          "Stripe subscription에 허용되지 않은 price가 있습니다.",
        );
      }
      if (
        selected &&
        canonicalSubscriptionWebhookJson(selected) !==
          canonicalSubscriptionWebhookJson(mapped)
      ) {
        throw new DomainValidationError(
          "Stripe subscription price들이 서로 다른 entitlement를 가집니다.",
        );
      }
      selected = mapped;
    }
    if (!selected) {
      throw new DomainValidationError("Stripe price mapping을 찾을 수 없습니다.");
    }
    return {
      eventId: requiredText(event.id, 500, "Stripe event ID"),
      limits: structuredClone(selected.limits),
      occurredAt: new Date(createdSeconds * 1_000).toISOString(),
      plan: selected.plan,
      providerCustomerId: stripeExpandableId(
        subscription.customer,
        "Stripe customer ID",
      ),
      providerSubscriptionId: requiredText(
        subscription.id,
        500,
        "Stripe subscription ID",
      ),
      status:
        eventType === "customer.subscription.deleted"
          ? "canceled"
          : stripeStatus(subscription.status),
      workspaceId,
    };
  }
}

export class SecretResolvingStripeSubscriptionWebhookVerifier
  implements SubscriptionProviderWebhookVerifier
{
  constructor(
    private readonly providerId: string,
    private readonly activeSecret: LicenseSignatureSecretSource,
    private readonly verificationSecrets:
      readonly LicenseSignatureSecretSource[],
    private readonly pricePlans:
      Readonly<Record<string, StripeSubscriptionPricePlan>>,
    private readonly secrets: RuntimeSecretResolver,
    private readonly options: Omit<
      StripeSubscriptionWebhookVerifierOptions,
      "verificationSecrets"
    >,
  ) {}

  async verify(input: VerifySubscriptionProviderWebhookInput) {
    try {
      const resolved = await Promise.all(
        [this.activeSecret, ...this.verificationSecrets].map((source) =>
          "reference" in source
            ? this.secrets.resolve(source.reference)
            : source.value,
        ),
      );
      const [active, ...previous] = resolved;
      if (!active) throw new Error("missing active Stripe secret");
      return new StripeSubscriptionWebhookVerifier(
        this.providerId,
        active,
        this.pricePlans,
        { ...this.options, verificationSecrets: previous },
      ).verify(input);
    } catch (error) {
      if (error instanceof DomainValidationError) throw error;
      throw new DomainForbiddenError(
        "Stripe 구독 webhook 인증 정보가 올바르지 않습니다.",
      );
    }
  }
}

function stripeSignature(value: string | undefined): {
  signatures: Uint8Array[];
  timestamp: number;
} {
  if (!value || value.length > 8_192) throw new Error("signature required");
  const parts = value.split(",").map((part) => part.trim().split("=", 2));
  const timestamps = parts
    .filter(([key]) => key === "t")
    .map(([, item]) => item);
  const signatureValues = parts
    .filter(([key]) => key === "v1")
    .map(([, item]) => item);
  if (
    timestamps.length !== 1 ||
    !/^\d{1,12}$/u.test(timestamps[0] ?? "") ||
    signatureValues.length < 1 ||
    signatureValues.length > 20
  ) {
    throw new Error("Stripe-Signature shape invalid");
  }
  const signatures = signatureValues.map((signature) => {
    if (!/^[a-fA-F0-9]{64}$/u.test(signature ?? "")) {
      throw new Error("Stripe v1 signature invalid");
    }
    return new Uint8Array(Buffer.from(signature!, "hex"));
  });
  const timestamp = Number(timestamps[0]);
  if (!Number.isSafeInteger(timestamp)) throw new Error("timestamp invalid");
  return { signatures, timestamp };
}

function normalizePricePlan(
  value: StripeSubscriptionPricePlan,
): StripeSubscriptionPricePlan {
  if (!["creator", "pro", "studio", "custom"].includes(value.plan)) {
    throw new Error("Stripe price plan이 올바르지 않습니다.");
  }
  const limits: SubscriptionLimits = {
    minimumMonitoringIntervalMinutes: integerInRange(
      value.limits.minimumMonitoringIntervalMinutes,
      60,
      43_200,
      "Stripe 최소 모니터링 주기",
    ),
  };
  if (value.limits.maxWorks !== undefined) {
    limits.maxWorks = integerInRange(
      value.limits.maxWorks,
      1,
      Number.MAX_SAFE_INTEGER,
      "Stripe 작품 수 한도",
    );
  }
  if (value.limits.maxStorageBytes !== undefined) {
    limits.maxStorageBytes = integerInRange(
      value.limits.maxStorageBytes,
      1,
      Number.MAX_SAFE_INTEGER,
      "Stripe 저장량 한도",
    );
  }
  if (value.limits.maxMonthlyMonitoringRuns !== undefined) {
    limits.maxMonthlyMonitoringRuns = integerInRange(
      value.limits.maxMonthlyMonitoringRuns,
      0,
      Number.MAX_SAFE_INTEGER,
      "Stripe 월 모니터링 한도",
    );
  }
  return { limits, plan: value.plan };
}

function stripeStatus(value: unknown): SubscriptionStatus {
  if (value === "trialing" || value === "active") return value;
  if (value === "canceled") return "canceled";
  if (
    value === "past_due" ||
    value === "unpaid" ||
    value === "incomplete" ||
    value === "incomplete_expired" ||
    value === "paused"
  ) {
    return "past_due";
  }
  throw new DomainValidationError("Stripe subscription status가 올바르지 않습니다.");
}

function stripeExpandableId(value: unknown, label: string): string {
  if (typeof value === "string") return requiredText(value, 500, label);
  return requiredText(requiredRecord(value, label).id, 500, label);
}

function requiredRecord(
  value: unknown,
  label: string,
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, maximum: number, label: string): string {
  if (typeof value !== "string") {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function integerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return value;
}

function secretBytes(value: string | Uint8Array): Uint8Array {
  const bytes = typeof value === "string"
    ? new TextEncoder().encode(value)
    : Uint8Array.from(value);
  if (bytes.byteLength < 16 || bytes.byteLength > 8_192) {
    throw new Error("Stripe webhook secret 길이가 올바르지 않습니다.");
  }
  return bytes;
}
