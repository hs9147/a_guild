import { createHash } from "node:crypto";

import {
  LicenseSignatureProviderError,
  type CreateLicenseSignatureProviderEnvelopeInput,
  type CreateLicenseSignatureProviderEnvelopeResult,
  type LicenseSignatureProvider,
} from "@artist-guild/domain";

export interface HttpJsonLicenseSignatureProviderOptions {
  authToken?: string;
  fetchImplementation?: typeof fetch;
  maximumDocumentBytes?: number;
  maximumResponseBytes?: number;
  requireAuthToken?: boolean;
  requireHttps?: boolean;
  timeoutMs?: number;
}

export class HttpJsonLicenseSignatureProvider
  implements LicenseSignatureProvider
{
  readonly providerId: string;
  private readonly authToken?: string;
  private readonly endpoint: URL;
  private readonly fetchImplementation: typeof fetch;
  private readonly maximumDocumentBytes: number;
  private readonly maximumResponseBytes: number;
  private readonly timeoutMs: number;

  constructor(
    providerId: string,
    endpointUrl: string,
    options: HttpJsonLicenseSignatureProviderOptions = {},
  ) {
    this.providerId = requiredText(providerId, "전자서명 공급자", 100);
    try {
      this.endpoint = new URL(endpointUrl);
    } catch {
      throw new Error("전자서명 공급자 URL이 올바르지 않습니다.");
    }
    if (
      !["http:", "https:"].includes(this.endpoint.protocol) ||
      this.endpoint.username ||
      this.endpoint.password ||
      this.endpoint.search ||
      this.endpoint.hash
    ) {
      throw new Error(
        "전자서명 공급자는 인증 정보, query, fragment가 없는 HTTP(S) URL이어야 합니다.",
      );
    }
    if (options.requireHttps && this.endpoint.protocol !== "https:") {
      throw new Error("운영 전자서명 공급자 URL은 HTTPS여야 합니다.");
    }
    const authToken = options.authToken?.trim();
    if (options.requireAuthToken && !authToken) {
      throw new Error("운영 전자서명 공급자 인증 token이 필요합니다.");
    }
    if (authToken) this.authToken = authToken;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.maximumDocumentBytes = boundedInteger(
      options.maximumDocumentBytes,
      20 * 1024 * 1024,
      1,
      100 * 1024 * 1024,
      "전자서명 PDF 최대 크기",
    );
    this.maximumResponseBytes = boundedInteger(
      options.maximumResponseBytes,
      64 * 1024,
      1,
      1024 * 1024,
      "전자서명 공급자 응답 최대 크기",
    );
    this.timeoutMs = boundedInteger(
      options.timeoutMs,
      30_000,
      100,
      120_000,
      "전자서명 공급자 timeout",
    );
  }

  async createEnvelope(
    input: CreateLicenseSignatureProviderEnvelopeInput,
  ): Promise<CreateLicenseSignatureProviderEnvelopeResult> {
    if (
      !(input.documentBytes instanceof Uint8Array) ||
      input.documentBytes.byteLength < 1 ||
      input.documentBytes.byteLength > this.maximumDocumentBytes
    ) {
      throw new LicenseSignatureProviderError(
        "signature_document_invalid",
        "전자서명 PDF 크기가 올바르지 않습니다.",
      );
    }
    const actualSha256 = createHash("sha256")
      .update(input.documentBytes)
      .digest("hex");
    if (actualSha256 !== input.documentSha256) {
      throw new LicenseSignatureProviderError(
        "signature_document_integrity_failed",
        "전자서명 PDF 무결성 검증에 실패했습니다.",
      );
    }
    let response: Response;
    try {
      response = await this.fetchImplementation(this.endpoint, {
        body: JSON.stringify({
          clientEnvelopeId: input.clientEnvelopeId,
          document: {
            contentBase64: Buffer.from(input.documentBytes).toString("base64"),
            fileName: input.documentFileName,
            sha256: input.documentSha256,
          },
          licenseDocumentId: input.licenseDocumentId,
          licenseId: input.licenseId,
          licenseRevisionNumber: input.licenseRevisionNumber,
          signer: {
            email: input.signerEmail,
            name: input.signerName,
          },
          workspaceId: input.workspaceId,
        }),
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "idempotency-key": input.idempotencyKey,
          ...(this.authToken
            ? { authorization: `Bearer ${this.authToken}` }
            : {}),
        },
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_provider_unavailable",
        error instanceof Error
          ? `전자서명 공급자 호출 실패: ${error.name}`
          : "전자서명 공급자 호출 실패",
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new LicenseSignatureProviderError(
        "signature_provider_rejected",
        `전자서명 공급자가 요청을 거부했습니다(${response.status}).`,
      );
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      !contentType.includes("application/json") &&
      !contentType.includes("+json")
    ) {
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_response",
        "전자서명 공급자 응답이 JSON 형식이 아닙니다.",
      );
    }
    try {
      const body = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await boundedResponseBytes(response, this.maximumResponseBytes),
        ),
      ) as unknown;
      if (!isRecord(body)) throw new Error("response shape invalid");
      const providerEnvelopeId = requiredText(
        stringValue(body.providerEnvelopeId),
        "공급자 봉투 식별자",
        500,
      );
      if (body.status !== "pending" && body.status !== "sent") {
        throw new Error("provider status invalid");
      }
      return { providerEnvelopeId, status: body.status };
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_response",
        "전자서명 공급자 응답 계약이 올바르지 않습니다.",
        { cause: error },
      );
    }
  }
}

export class DisabledLicenseSignatureProvider
  implements LicenseSignatureProvider
{
  readonly providerId = "disabled";

  async createEnvelope(): Promise<never> {
    throw new LicenseSignatureProviderError(
      "signature_provider_not_configured",
      "전자서명 공급자가 구성되지 않았습니다.",
    );
  }
}

async function boundedResponseBytes(
  response: Response,
  maximumBytes: number,
): Promise<Uint8Array> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new Error("provider response too large");
  }
  if (!response.body) throw new Error("provider response body missing");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      totalBytes += result.value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw new Error("provider response too large");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  if (typeof value !== "string") throw new Error("string missing");
  return value;
}

function requiredText(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximum ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  const normalized = value ?? fallback;
  if (
    !Number.isSafeInteger(normalized) ||
    normalized < minimum ||
    normalized > maximum
  ) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}
