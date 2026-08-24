import { createHash } from "node:crypto";

import {
  LicenseSignatureProviderError,
  type CreateLicenseSignatureProviderEnvelopeInput,
  type CreateLicenseSignatureProviderEnvelopeResult,
  type FetchLicenseSignatureCompletionArtifactsInput,
  type FetchLicenseSignatureCompletionArtifactsResult,
  type LicenseSignatureProvider,
} from "@artist-guild/domain";

export interface HttpJsonLicenseSignatureProviderOptions {
  authToken?: string;
  authTokenResolver?: () => Promise<string>;
  completionEndpointUrl?: string;
  fetchImplementation?: typeof fetch;
  maximumArtifactResponseBytes?: number;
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
  private readonly authTokenResolver: (() => Promise<string>) | undefined;
  private readonly completionEndpoint?: URL;
  private readonly endpoint: URL;
  private readonly fetchImplementation: typeof fetch;
  private readonly maximumDocumentBytes: number;
  private readonly maximumArtifactResponseBytes: number;
  private readonly maximumResponseBytes: number;
  private readonly timeoutMs: number;

  constructor(
    providerId: string,
    endpointUrl: string,
    options: HttpJsonLicenseSignatureProviderOptions = {},
  ) {
    this.providerId = requiredText(providerId, "전자서명 공급자", 100);
    this.endpoint = providerUrl(endpointUrl, options.requireHttps);
    if (options.completionEndpointUrl) {
      this.completionEndpoint = providerUrl(
        options.completionEndpointUrl,
        options.requireHttps,
      );
    }
    const authToken = options.authToken?.trim();
    if (
      options.requireAuthToken &&
      !authToken &&
      !options.authTokenResolver
    ) {
      throw new Error("운영 전자서명 공급자 인증 token이 필요합니다.");
    }
    if (authToken) this.authToken = authToken;
    this.authTokenResolver = options.authTokenResolver;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.maximumDocumentBytes = boundedInteger(
      options.maximumDocumentBytes,
      20 * 1024 * 1024,
      1,
      100 * 1024 * 1024,
      "전자서명 PDF 최대 크기",
    );
    this.maximumArtifactResponseBytes = boundedInteger(
      options.maximumArtifactResponseBytes,
      35 * 1024 * 1024,
      1,
      150 * 1024 * 1024,
      "전자서명 완료 산출물 응답 최대 크기",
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
          ...(await this.authorizationHeaders()),
        },
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof LicenseSignatureProviderError) throw error;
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
    const contentType =
      response.headers.get("content-type")?.toLowerCase() ?? "";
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
      if (error instanceof LicenseSignatureProviderError) throw error;
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_response",
        "전자서명 공급자 응답 계약이 올바르지 않습니다.",
        { cause: error },
      );
    }
  }

  async fetchCompletionArtifacts(
    input: FetchLicenseSignatureCompletionArtifactsInput,
  ): Promise<FetchLicenseSignatureCompletionArtifactsResult> {
    if (!this.completionEndpoint) {
      throw new LicenseSignatureProviderError(
        "signature_completion_endpoint_not_configured",
        "전자서명 완료 산출물 조회 endpoint가 구성되지 않았습니다.",
      );
    }
    let response: Response;
    try {
      response = await this.fetchImplementation(this.completionEndpoint, {
        body: JSON.stringify({
          completionProofId: requiredText(
            input.completionProofId,
            "완료 증명 식별자",
            500,
          ),
          providerEnvelopeId: requiredText(
            input.providerEnvelopeId,
            "공급자 봉투 식별자",
            500,
          ),
        }),
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          ...(await this.authorizationHeaders()),
        },
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof LicenseSignatureProviderError) throw error;
      throw new LicenseSignatureProviderError(
        "signature_provider_unavailable",
        error instanceof Error
          ? `전자서명 완료 산출물 조회 실패: ${error.name}`
          : "전자서명 완료 산출물 조회 실패",
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new LicenseSignatureProviderError(
        "signature_provider_rejected",
        `전자서명 공급자가 완료 산출물 조회를 거부했습니다(${response.status}).`,
      );
    }
    const contentType =
      response.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      !contentType.includes("application/json") &&
      !contentType.includes("+json")
    ) {
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_response",
        "전자서명 완료 산출물 응답이 JSON 형식이 아닙니다.",
      );
    }
    try {
      const body = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await boundedResponseBytes(
            response,
            this.maximumArtifactResponseBytes,
          ),
        ),
      ) as unknown;
      if (!isRecord(body)) throw new Error("response shape invalid");
      return {
        certificate: parseArtifact(body.certificate, "완료 인증서"),
        completedDocument: parseArtifact(
          body.completedDocument,
          "완료 서명 문서",
        ),
      };
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_response",
        "전자서명 완료 산출물 응답 계약이 올바르지 않습니다.",
        { cause: error },
      );
    }
  }

  private async authorizationHeaders(): Promise<Record<string, string>> {
    if (this.authToken) {
      return { authorization: `Bearer ${this.authToken}` };
    }
    if (!this.authTokenResolver) return {};
    try {
      const token = await this.authTokenResolver();
      const normalized = token.trim();
      if (
        !normalized ||
        Buffer.byteLength(normalized, "utf8") > 64 * 1024 ||
        /[\u0000-\u001f\u007f]/u.test(normalized)
      ) {
        throw new Error("provider token invalid");
      }
      return { authorization: `Bearer ${normalized}` };
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        "전자서명 공급자 인증 정보를 확인할 수 없습니다.",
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

  async fetchCompletionArtifacts(): Promise<never> {
    throw new LicenseSignatureProviderError(
      "signature_provider_not_configured",
      "전자서명 공급자가 구성되지 않았습니다.",
    );
  }
}

function parseArtifact(value: unknown, label: string) {
  if (!isRecord(value)) throw new Error(`${label} shape invalid`);
  const contentType = requiredText(
    stringValue(value.contentType),
    `${label} Content-Type`,
    200,
  ).toLowerCase();
  const encoded = stringValue(value.contentBase64);
  if (
    !encoded ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)
  ) {
    throw new Error(`${label} base64 invalid`);
  }
  const bytes = Uint8Array.from(Buffer.from(encoded, "base64"));
  if (
    bytes.byteLength < 1 ||
    Buffer.from(bytes).toString("base64") !== encoded
  ) {
    throw new Error(`${label} base64 invalid`);
  }
  return { bytes, contentType };
}

function providerUrl(value: string, requireHttps: boolean | undefined): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("전자서명 공급자 URL이 올바르지 않습니다.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "전자서명 공급자는 인증 정보, query, fragment가 없는 HTTP(S) URL이어야 합니다.",
    );
  }
  if (requireHttps && url.protocol !== "https:") {
    throw new Error("운영 전자서명 공급자 URL은 HTTPS여야 합니다.");
  }
  return url;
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
