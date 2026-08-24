import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import {
  DomainForbiddenError,
  type LicenseSignatureWebhookVerifier,
  type VerifyLicenseSignatureWebhookInput,
} from "@artist-guild/domain";

import type { RuntimeSecretResolver } from "../secrets/runtime-secret-resolver.js";

export interface HmacLicenseSignatureWebhookVerifierOptions {
  clock?: { now(): Date };
  maximumAgeSeconds?: number;
  maximumFutureSkewSeconds?: number;
  verificationSecrets?: readonly (string | Uint8Array)[];
}

export type LicenseSignatureSecretSource =
  | { reference: string }
  | { value: string | Uint8Array };

export class HmacLicenseSignatureWebhookVerifier
  implements LicenseSignatureWebhookVerifier
{
  private readonly clock: { now(): Date };
  private readonly maximumAgeSeconds: number;
  private readonly maximumFutureSkewSeconds: number;
  private readonly providerId: string;
  private readonly secrets: readonly Uint8Array[];

  constructor(
    providerId: string,
    secret: string | Uint8Array,
    options: HmacLicenseSignatureWebhookVerifierOptions = {},
  ) {
    this.providerId = requiredText(providerId, "전자서명 공급자", 100);
    this.secrets = [secret, ...(options.verificationSecrets ?? [])].map(
      normalizedSecret,
    );
    this.clock = options.clock ?? { now: () => new Date() };
    this.maximumAgeSeconds = positiveInteger(
      options.maximumAgeSeconds,
      300,
      "전자서명 webhook 최대 지연",
    );
    this.maximumFutureSkewSeconds = positiveInteger(
      options.maximumFutureSkewSeconds,
      60,
      "전자서명 webhook 미래 허용 오차",
    );
  }

  async verify(
    input: VerifyLicenseSignatureWebhookInput,
  ): Promise<{ payloadSha256: string }> {
    try {
      if (input.provider !== this.providerId) throw new Error("provider mismatch");
      if (!input.timestamp || !/^(?:0|[1-9][0-9]{0,12})$/u.test(input.timestamp)) {
        throw new Error("timestamp invalid");
      }
      const timestampSeconds = Number(input.timestamp);
      if (!Number.isSafeInteger(timestampSeconds)) throw new Error("timestamp invalid");
      const nowSeconds = Math.floor(this.clock.now().getTime() / 1_000);
      if (
        timestampSeconds < nowSeconds - this.maximumAgeSeconds ||
        timestampSeconds > nowSeconds + this.maximumFutureSkewSeconds
      ) {
        throw new Error("timestamp outside replay window");
      }
      const match = input.signature
        ? /^sha256=([a-f0-9]{64})$/u.exec(input.signature.trim().toLowerCase())
        : null;
      if (!match?.[1]) throw new Error("signature invalid");
      const canonicalPayload = canonicalJson(input.payload);
      const actual = Buffer.from(match[1], "hex");
      let verified = false;
      for (const secret of this.secrets) {
        const expected = createHmac("sha256", secret)
          .update(`${input.timestamp}.${canonicalPayload}`, "utf8")
          .digest();
        verified =
          (actual.byteLength === expected.byteLength &&
            timingSafeEqual(actual, expected)) ||
          verified;
      }
      if (!verified) {
        throw new Error("signature mismatch");
      }
      return {
        payloadSha256: createHash("sha256")
          .update(canonicalPayload, "utf8")
          .digest("hex"),
      };
    } catch {
      throw new DomainForbiddenError(
        "전자서명 webhook 인증 정보가 올바르지 않습니다.",
      );
    }
  }
}

export class SecretResolvingLicenseSignatureWebhookVerifier
  implements LicenseSignatureWebhookVerifier
{
  constructor(
    private readonly providerId: string,
    private readonly activeSecret: LicenseSignatureSecretSource,
    private readonly verificationSecrets: readonly LicenseSignatureSecretSource[],
    private readonly secrets: RuntimeSecretResolver,
    private readonly options: Omit<
      HmacLicenseSignatureWebhookVerifierOptions,
      "verificationSecrets"
    > = {},
  ) {}

  async verify(
    input: VerifyLicenseSignatureWebhookInput,
  ): Promise<{ payloadSha256: string }> {
    try {
      const [activeSecret, ...verificationSecrets] = await Promise.all([
        resolveSecretSource(this.activeSecret, this.secrets),
        ...this.verificationSecrets.map((source) =>
          resolveSecretSource(source, this.secrets),
        ),
      ]);
      if (!activeSecret) throw new Error("active secret missing");
      return new HmacLicenseSignatureWebhookVerifier(
        this.providerId,
        activeSecret,
        { ...this.options, verificationSecrets },
      ).verify(input);
    } catch {
      throw new DomainForbiddenError(
        "전자서명 webhook 인증 정보가 올바르지 않습니다.",
      );
    }
  }
}

export class DisabledLicenseSignatureWebhookVerifier
  implements LicenseSignatureWebhookVerifier
{
  async verify(): Promise<never> {
    throw new DomainForbiddenError(
      "전자서명 webhook 검증기가 구성되지 않았습니다.",
    );
  }
}

export function canonicalLicenseSignatureWebhookJson(value: unknown): string {
  return canonicalJson(value);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0,
        )
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  throw new Error("webhook payload contains unsupported value");
}

function requiredText(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function normalizedSecret(value: string | Uint8Array): Uint8Array {
  const normalized =
    typeof value === "string"
      ? new TextEncoder().encode(value.trim())
      : Uint8Array.from(value);
  if (normalized.byteLength < 32) {
    throw new Error("전자서명 webhook secret은 32바이트 이상이어야 합니다.");
  }
  return normalized;
}

async function resolveSecretSource(
  source: LicenseSignatureSecretSource,
  resolver: RuntimeSecretResolver,
): Promise<string | Uint8Array> {
  return "reference" in source
    ? resolver.resolve(source.reference)
    : source.value;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  label: string,
): number {
  const normalized = value ?? fallback;
  if (!Number.isSafeInteger(normalized) || normalized < 1) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}
