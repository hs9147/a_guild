import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import type { LicenseSignatureWebhookRequest } from "@artist-guild/contracts";
import {
  DomainForbiddenError,
  DomainValidationError,
  type LicenseSignatureWebhookVerifier,
  type VerifyLicenseSignatureWebhookInput,
} from "@artist-guild/domain";

import type { RuntimeSecretResolver } from "../secrets/runtime-secret-resolver.js";
import {
  canonicalLicenseSignatureWebhookJson,
  type LicenseSignatureSecretSource,
} from "./hmac-license-signature-webhook-verifier.js";

export interface DocuSignLicenseSignatureWebhookVerifierOptions {
  clock?: { now(): Date };
  envelopeIdCustomField?: string;
  maximumAgeSeconds?: number;
  maximumFutureSkewSeconds?: number;
  verificationSecrets?: readonly (string | Uint8Array)[];
  workspaceIdCustomField?: string;
}

const EVENT_STATUS = new Map<
  string,
  LicenseSignatureWebhookRequest["status"]
>([
  ["envelope-completed", "completed"],
  ["envelope-declined", "declined"],
  ["envelope-sent", "sent"],
  ["envelope-voided", "voided"],
]);

/** Verifies DocuSign Connect HMAC over the exact request body and maps JSON SIM. */
export class DocuSignLicenseSignatureWebhookVerifier
  implements LicenseSignatureWebhookVerifier
{
  private readonly accountId: string;
  private readonly clock: { now(): Date };
  private readonly envelopeIdCustomField: string;
  private readonly maximumAgeSeconds: number;
  private readonly maximumFutureSkewSeconds: number;
  private readonly providerId: string;
  private readonly secrets: readonly Uint8Array[];
  private readonly workspaceIdCustomField: string;

  constructor(
    providerId: string,
    accountId: string,
    activeSecret: string | Uint8Array,
    options: DocuSignLicenseSignatureWebhookVerifierOptions = {},
  ) {
    this.providerId = requiredText(providerId, 100, "DocuSign 공급자 ID");
    this.accountId = requiredText(accountId, 200, "DocuSign account ID");
    this.secrets = [
      activeSecret,
      ...(options.verificationSecrets ?? []),
    ].map(secretBytes);
    this.clock = options.clock ?? { now: () => new Date() };
    this.maximumAgeSeconds = integerInRange(
      options.maximumAgeSeconds ?? 30 * 24 * 60 * 60,
      1,
      90 * 24 * 60 * 60,
      "DocuSign Connect event 최대 수명",
    );
    this.maximumFutureSkewSeconds = integerInRange(
      options.maximumFutureSkewSeconds ?? 300,
      0,
      86_400,
      "DocuSign Connect 미래 허용 오차",
    );
    this.envelopeIdCustomField = requiredText(
      options.envelopeIdCustomField ?? "artist_guild_envelope_id",
      100,
      "DocuSign 봉투 custom field",
    );
    this.workspaceIdCustomField = requiredText(
      options.workspaceIdCustomField ?? "artist_guild_workspace_id",
      100,
      "DocuSign 작업공간 custom field",
    );
  }

  async verify(input: VerifyLicenseSignatureWebhookInput) {
    let payload: Record<string, unknown>;
    let payloadSha256: string;
    try {
      if (input.provider !== this.providerId) throw new Error("provider mismatch");
      const rawPayload = input.rawPayload;
      if (
        !rawPayload ||
        rawPayload.byteLength < 2 ||
        rawPayload.byteLength > 1024 * 1024
      ) {
        throw new Error("raw payload required");
      }
      if (input.algorithm) {
        const algorithm = input.algorithm.replace(/[^a-z0-9]/giu, "").toLowerCase();
        if (algorithm !== "sha256" && algorithm !== "hmacsha256") {
          throw new Error("digest algorithm mismatch");
        }
      }
      const signatures = signatureBytes(input.signature);
      const verified = this.secrets.some((secret) => {
        const expected = createHmac("sha256", secret)
          .update(rawPayload)
          .digest();
        return signatures.some(
          (signature) =>
            signature.byteLength === expected.byteLength &&
            timingSafeEqual(signature, expected),
        );
      });
      if (!verified) throw new Error("signature mismatch");

      payloadSha256 = createHash("sha256").update(rawPayload).digest("hex");
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(
        rawPayload,
      );
      const parsed: unknown = JSON.parse(decoded);
      if (!isRecord(parsed)) throw new Error("JSON SIM object missing");
      if (
        canonicalLicenseSignatureWebhookJson(parsed) !==
        canonicalLicenseSignatureWebhookJson(input.payload)
      ) {
        throw new Error("parsed payload mismatch");
      }
      payload = parsed;
      this.assertFresh(payload);
    } catch {
      throw new DomainForbiddenError(
        "DocuSign Connect webhook 인증 정보가 올바르지 않습니다.",
      );
    }
    return {
      normalizedPayload: this.normalize(payload, payloadSha256),
      payloadSha256,
    };
  }

  private assertFresh(payload: Record<string, unknown>): void {
    const generatedAt = timestamp(
      payload.generatedDateTime,
      "DocuSign event 생성 시각",
    );
    const generatedSeconds = Math.floor(new Date(generatedAt).getTime() / 1_000);
    const nowSeconds = Math.floor(this.clock.now().getTime() / 1_000);
    if (
      !Number.isSafeInteger(nowSeconds) ||
      generatedSeconds < nowSeconds - this.maximumAgeSeconds ||
      generatedSeconds > nowSeconds + this.maximumFutureSkewSeconds
    ) {
      throw new Error("event outside replay window");
    }
  }

  private normalize(
    payload: Record<string, unknown>,
    payloadSha256: string,
  ): LicenseSignatureWebhookRequest {
    const event = requiredText(payload.event, 200, "DocuSign event type").toLowerCase();
    const status = EVENT_STATUS.get(event);
    if (!status) {
      throw new DomainValidationError(
        "지원하지 않는 DocuSign Connect event입니다.",
      );
    }
    if (payload.apiVersion !== "v2.1") {
      throw new DomainValidationError(
        "DocuSign Connect API version이 올바르지 않습니다.",
      );
    }
    const data = requiredRecord(payload.data, "DocuSign event data");
    if (requiredText(data.accountId, 200, "DocuSign account ID") !== this.accountId) {
      throw new DomainValidationError(
        "DocuSign Connect account가 구성과 일치하지 않습니다.",
      );
    }
    const summary = requiredRecord(
      data.envelopeSummary,
      "DocuSign envelope summary",
    );
    const providerEnvelopeId = requiredText(
      data.envelopeId,
      500,
      "DocuSign envelope ID",
    );
    const summaryEnvelopeId = optionalText(summary.envelopeId, 500);
    if (summaryEnvelopeId && summaryEnvelopeId !== providerEnvelopeId) {
      throw new DomainValidationError(
        "DocuSign envelope ID 값들이 일치하지 않습니다.",
      );
    }
    const customFields = requiredRecord(
      summary.customFields,
      "DocuSign envelope custom fields",
    );
    const textCustomFields = requiredArray(
      customFields.textCustomFields,
      "DocuSign text custom fields",
      100,
    );
    const envelopeId = customFieldValue(
      textCustomFields,
      this.envelopeIdCustomField,
      200,
    );
    const workspaceId = customFieldValue(
      textCustomFields,
      this.workspaceIdCustomField,
      200,
    );
    const base = {
      envelopeId,
      eventId: `docusign:${payloadSha256}`,
      occurredAt: eventOccurredAt(status, payload, summary),
      providerEnvelopeId,
      status,
      workspaceId,
    };
    if (status === "completed") {
      const signer = onlySigner(summary, "completed");
      return {
        ...base,
        completionProofId: providerEnvelopeId,
        signerEmail: email(signer.email),
        signerName: requiredText(signer.name, 200, "DocuSign 완료 서명자 이름"),
        status,
      };
    }
    if (status === "declined") {
      const signer = onlySigner(summary, "declined");
      const declineReason = optionalText(signer.declinedReason, 2_000);
      return { ...base, ...(declineReason ? { declineReason } : {}), status };
    }
    return { ...base, status };
  }
}

export class SecretResolvingDocuSignLicenseSignatureWebhookVerifier
  implements LicenseSignatureWebhookVerifier
{
  constructor(
    private readonly providerId: string,
    private readonly accountId: string,
    private readonly activeSecret: LicenseSignatureSecretSource,
    private readonly verificationSecrets: readonly LicenseSignatureSecretSource[],
    private readonly secrets: RuntimeSecretResolver,
    private readonly options: Omit<
      DocuSignLicenseSignatureWebhookVerifierOptions,
      "verificationSecrets"
    > = {},
  ) {}

  async verify(input: VerifyLicenseSignatureWebhookInput) {
    let activeSecret: string | Uint8Array;
    let verificationSecrets: (string | Uint8Array)[];
    try {
      [activeSecret, ...verificationSecrets] = await Promise.all([
        resolveSecretSource(this.activeSecret, this.secrets),
        ...this.verificationSecrets.map((source) =>
          resolveSecretSource(source, this.secrets),
        ),
      ]);
    } catch {
      throw new DomainForbiddenError(
        "DocuSign Connect webhook 인증 정보를 확인할 수 없습니다.",
      );
    }
    return new DocuSignLicenseSignatureWebhookVerifier(
      this.providerId,
      this.accountId,
      activeSecret,
      { ...this.options, verificationSecrets },
    ).verify(input);
  }
}

function eventOccurredAt(
  status: LicenseSignatureWebhookRequest["status"],
  payload: Record<string, unknown>,
  summary: Record<string, unknown>,
): string {
  const field =
    status === "completed"
      ? "completedDateTime"
      : status === "declined"
        ? "declinedDateTime"
        : status === "voided"
          ? "voidedDateTime"
          : "sentDateTime";
  return timestamp(
    summary[field] ?? payload.generatedDateTime,
    `DocuSign ${status} 시각`,
  );
}

function onlySigner(
  summary: Record<string, unknown>,
  expectedStatus: "completed" | "declined",
): Record<string, unknown> {
  const recipients = requiredRecord(summary.recipients, "DocuSign recipients");
  const signers = requiredArray(recipients.signers, "DocuSign signers", 100)
    .map((value) => requiredRecord(value, "DocuSign signer"))
    .filter(
      (signer) =>
        optionalText(signer.status, 100)?.toLowerCase() === expectedStatus,
    );
  if (signers.length !== 1) {
    throw new DomainValidationError(
      `DocuSign ${expectedStatus} 서명자는 정확히 한 명이어야 합니다.`,
    );
  }
  return signers[0]!;
}

function customFieldValue(
  fields: unknown[],
  expectedName: string,
  maximum: number,
): string {
  const matches = fields
    .map((value) => requiredRecord(value, "DocuSign text custom field"))
    .filter((field) => field.name === expectedName);
  if (matches.length !== 1) {
    throw new DomainValidationError(
      `DocuSign ${expectedName} custom field가 정확히 하나여야 합니다.`,
    );
  }
  return requiredText(matches[0]!.value, maximum, `DocuSign ${expectedName}`);
}

function signatureBytes(value: string | undefined): Uint8Array[] {
  if (!value) throw new Error("signature missing");
  const values = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (values.length < 1 || values.length > 100) throw new Error("signature count invalid");
  return values.map((encoded) => {
    if (
      encoded.length !== 44 ||
      !/^[A-Za-z0-9+/]{43}=$/u.test(encoded)
    ) {
      throw new Error("signature encoding invalid");
    }
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.byteLength !== 32 || bytes.toString("base64") !== encoded) {
      throw new Error("signature encoding invalid");
    }
    return bytes;
  });
}

function secretBytes(value: string | Uint8Array): Uint8Array {
  const bytes =
    typeof value === "string"
      ? new TextEncoder().encode(value.trim())
      : Uint8Array.from(value);
  if (bytes.byteLength < 32 || bytes.byteLength > 64 * 1024) {
    throw new Error("DocuSign Connect HMAC secret은 32바이트 이상이어야 합니다.");
  }
  return bytes;
}

async function resolveSecretSource(
  source: LicenseSignatureSecretSource,
  resolver: RuntimeSecretResolver,
): Promise<string | Uint8Array> {
  return "reference" in source
    ? resolver.resolve(source.reference)
    : source.value;
}

function requiredRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  return value;
}

function requiredArray(value: unknown, label: string, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > maximum) {
    throw new DomainValidationError(`${label} 구성이 올바르지 않습니다.`);
  }
  return value;
}

function requiredText(value: unknown, maximum: number, label: string): string {
  if (typeof value !== "string") throw new DomainValidationError(`${label}가 없습니다.`);
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximum ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function optionalText(value: unknown, maximum: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return requiredText(value, maximum, "DocuSign 선택 값");
}

function timestamp(value: unknown, label: string): string {
  const raw = requiredText(value, 100, label);
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return date.toISOString();
}

function email(value: unknown): string {
  const normalized = requiredText(value, 320, "DocuSign 서명자 이메일").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)) {
    throw new DomainValidationError("DocuSign 서명자 이메일이 올바르지 않습니다.");
  }
  return normalized;
}

function integerInRange(
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
