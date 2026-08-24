import { createHash } from "node:crypto";

import {
  LicenseSignatureProviderError,
  type CreateLicenseSignatureProviderEnvelopeInput,
  type CreateLicenseSignatureProviderEnvelopeResult,
  type FetchLicenseSignatureCompletionArtifactsInput,
  type FetchLicenseSignatureCompletionArtifactsResult,
  type LicenseSignatureProvider,
} from "@artist-guild/domain";
import { PDFDocument } from "pdf-lib";

export interface DocuSignLicenseSignatureProviderOptions {
  accessToken?: string;
  accessTokenResolver?: () => Promise<string>;
  emailSubjectPrefix?: string;
  fetchImplementation?: typeof fetch;
  maximumCertificateBytes?: number;
  maximumDocumentBytes?: number;
  maximumResponseBytes?: number;
  requireAccessToken?: boolean;
  requireHttps?: boolean;
  signaturePageBottomOffset?: number;
  signatureXPosition?: number;
  timeoutMs?: number;
}

/**
 * DocuSign eSignature REST v2.1 adapter.
 *
 * OAuth token acquisition remains outside this adapter so callers can use a
 * short-lived token broker or runtime secret resolver without persisting a
 * refresh token in the application process.
 */
export class DocuSignLicenseSignatureProvider
  implements LicenseSignatureProvider
{
  private readonly accessToken: string | undefined;
  private readonly accessTokenResolver: (() => Promise<string>) | undefined;
  private readonly accountId: string;
  private readonly emailSubjectPrefix: string;
  private readonly fetchImplementation: typeof fetch;
  private readonly maximumCertificateBytes: number;
  private readonly maximumDocumentBytes: number;
  private readonly maximumResponseBytes: number;
  private readonly restBaseUrl: URL;
  private readonly signaturePageBottomOffset: number;
  private readonly signatureXPosition: number;
  private readonly timeoutMs: number;

  constructor(
    readonly providerId: string,
    accountId: string,
    restBaseUrl: string,
    options: DocuSignLicenseSignatureProviderOptions = {},
  ) {
    this.providerId = requiredText(providerId, 100, "DocuSign 공급자 ID");
    this.accountId = requiredText(accountId, 200, "DocuSign account ID");
    this.restBaseUrl = serviceUrl(restBaseUrl, options.requireHttps);
    const accessToken = options.accessToken?.trim();
    if (
      options.requireAccessToken &&
      !accessToken &&
      !options.accessTokenResolver
    ) {
      throw new Error("운영 DocuSign access token이 필요합니다.");
    }
    this.accessToken = accessToken || undefined;
    this.accessTokenResolver = options.accessTokenResolver;
    this.emailSubjectPrefix = requiredText(
      options.emailSubjectPrefix ?? "Artist Guild license",
      80,
      "DocuSign 메일 제목 prefix",
    );
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.maximumDocumentBytes = integerInRange(
      options.maximumDocumentBytes ?? 20 * 1024 * 1024,
      1,
      100 * 1024 * 1024,
      "DocuSign 문서 최대 크기",
    );
    this.maximumCertificateBytes = integerInRange(
      options.maximumCertificateBytes ?? 5 * 1024 * 1024,
      1,
      20 * 1024 * 1024,
      "DocuSign 인증서 최대 크기",
    );
    this.maximumResponseBytes = integerInRange(
      options.maximumResponseBytes ?? 64 * 1024,
      1,
      1024 * 1024,
      "DocuSign JSON 응답 최대 크기",
    );
    this.signaturePageBottomOffset = integerInRange(
      options.signaturePageBottomOffset ?? 92,
      50,
      300,
      "DocuSign 서명 하단 여백",
    );
    this.signatureXPosition = integerInRange(
      options.signatureXPosition ?? 160,
      0,
      500,
      "DocuSign 서명 X 위치",
    );
    this.timeoutMs = integerInRange(
      options.timeoutMs ?? 30_000,
      100,
      120_000,
      "DocuSign timeout",
    );
  }

  async createEnvelope(
    input: CreateLicenseSignatureProviderEnvelopeInput,
  ): Promise<CreateLicenseSignatureProviderEnvelopeResult> {
    this.assertSourceDocument(input);
    let sourcePdf: PDFDocument;
    try {
      sourcePdf = await PDFDocument.load(input.documentBytes, {
        ignoreEncryption: false,
        updateMetadata: false,
      });
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_document_invalid",
        "DocuSign 원본 PDF 구조가 올바르지 않습니다.",
        { cause: error },
      );
    }
    const signingPage = sourcePdf.getPage(sourcePdf.getPageCount() - 1);
    const signingY = Math.max(
      0,
      Math.floor(signingPage.getHeight() - this.signaturePageBottomOffset),
    );
    const clientEnvelopeId = requiredText(
      input.clientEnvelopeId,
      200,
      "내부 전자서명 봉투 ID",
    );
    const workspaceId = requiredText(
      input.workspaceId,
      200,
      "작업공간 ID",
    );
    const response = await this.request(
      this.envelopeUrl(),
      {
        body: JSON.stringify({
          customFields: {
            textCustomFields: [
              {
                name: "artist_guild_envelope_id",
                required: "true",
                show: "false",
                value: clientEnvelopeId,
              },
              {
                name: "artist_guild_workspace_id",
                required: "true",
                show: "false",
                value: workspaceId,
              },
            ],
          },
          documents: [
            {
              documentBase64: Buffer.from(input.documentBytes).toString(
                "base64",
              ),
              documentId: "1",
              fileExtension: "pdf",
              name: requiredText(
                input.documentFileName,
                255,
                "DocuSign 문서 파일명",
              ),
            },
          ],
          emailSubject: `${this.emailSubjectPrefix} ${requiredText(
            input.licenseId,
            200,
            "라이선스 ID",
          ).slice(0, 80)} r${positiveInteger(
            input.licenseRevisionNumber,
            "라이선스 리비전",
          )}`.slice(0, 100),
          recipients: {
            signers: [
              {
                email: email(input.signerEmail),
                name: requiredText(input.signerName, 200, "서명자 이름"),
                recipientId: "1",
                routingOrder: "1",
                tabs: {
                  signHereTabs: [
                    {
                      documentId: "1",
                      pageNumber: String(sourcePdf.getPageCount()),
                      xPosition: String(this.signatureXPosition),
                      yPosition: String(signingY),
                    },
                  ],
                },
              },
            ],
          },
          status: "sent",
          // DocuSign retains a sender-generated transaction ID for seven days
          // and uses it to resolve uncertain create retries.
          transactionId: requiredText(
            input.idempotencyKey,
            100,
            "DocuSign transaction ID",
          ),
        }),
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        method: "POST",
      },
      "전자서명 봉투 생성",
    );
    const body = await jsonBody(response, this.maximumResponseBytes);
    const providerEnvelopeId = requiredText(
      body.envelopeId,
      500,
      "DocuSign envelope ID",
    );
    const status = optionalText(body.status)?.toLowerCase();
    if (status && !["created", "processing", "sent"].includes(status)) {
      throw invalidResponse("DocuSign 봉투 상태가 올바르지 않습니다.");
    }
    return {
      providerEnvelopeId,
      status: status === "sent" ? "sent" : "pending",
    };
  }

  async fetchCompletionArtifacts(
    input: FetchLicenseSignatureCompletionArtifactsInput,
  ): Promise<FetchLicenseSignatureCompletionArtifactsResult> {
    const envelopeId = requiredText(
      input.providerEnvelopeId,
      500,
      "DocuSign envelope ID",
    );
    if (
      requiredText(
        input.completionProofId,
        500,
        "DocuSign 완료 증명 ID",
      ) !== envelopeId
    ) {
      throw new LicenseSignatureProviderError(
        "signature_completion_proof_mismatch",
        "DocuSign 완료 증명 ID가 봉투 ID와 일치하지 않습니다.",
      );
    }
    const [documentResponse, certificateResponse] = await Promise.all([
      this.request(
        this.documentUrl(envelopeId, "combined", { certificate: "false" }),
        { headers: { accept: "application/pdf" }, method: "GET" },
        "완료 문서 조회",
      ),
      this.request(
        this.documentUrl(envelopeId, "certificate"),
        { headers: { accept: "application/pdf" }, method: "GET" },
        "완료 인증서 조회",
      ),
    ]);
    return {
      certificate: {
        bytes: await pdfBody(
          certificateResponse,
          this.maximumCertificateBytes,
          "DocuSign 완료 인증서",
        ),
        contentType: "application/pdf",
      },
      completedDocument: {
        bytes: await pdfBody(
          documentResponse,
          this.maximumDocumentBytes,
          "DocuSign 완료 문서",
        ),
        contentType: "application/pdf",
      },
    };
  }

  private assertSourceDocument(
    input: CreateLicenseSignatureProviderEnvelopeInput,
  ): void {
    if (
      !(input.documentBytes instanceof Uint8Array) ||
      input.documentBytes.byteLength < 5 ||
      input.documentBytes.byteLength > this.maximumDocumentBytes ||
      Buffer.from(input.documentBytes.subarray(0, 5)).toString("ascii") !==
        "%PDF-"
    ) {
      throw new LicenseSignatureProviderError(
        "signature_document_invalid",
        "DocuSign 원본 문서가 유효한 PDF가 아닙니다.",
      );
    }
    const actual = createHash("sha256")
      .update(input.documentBytes)
      .digest("hex");
    if (actual !== input.documentSha256) {
      throw new LicenseSignatureProviderError(
        "signature_document_integrity_failed",
        "DocuSign 원본 문서 SHA-256이 일치하지 않습니다.",
      );
    }
  }

  private documentUrl(
    envelopeId: string,
    documentId: string,
    query?: Record<string, string>,
  ): URL {
    const url = this.envelopeUrl();
    url.pathname += `/${encodeURIComponent(envelopeId)}/documents/${encodeURIComponent(
      documentId,
    )}`;
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }
    return url;
  }

  private envelopeUrl(): URL {
    const url = new URL(this.restBaseUrl);
    const prefix = url.pathname.replace(/\/$/u, "");
    url.pathname = `${prefix}/v2.1/accounts/${encodeURIComponent(
      this.accountId,
    )}/envelopes`;
    return url;
  }

  private async request(
    url: URL,
    init: RequestInit,
    operation: string,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImplementation(url, {
        ...init,
        headers: {
          ...init.headers,
          authorization: `Bearer ${await this.resolveAccessToken()}`,
        },
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof LicenseSignatureProviderError) throw error;
      throw new LicenseSignatureProviderError(
        "signature_provider_unavailable",
        `${operation} 중 DocuSign을 호출하지 못했습니다.`,
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new LicenseSignatureProviderError(
        "signature_provider_rejected",
        `${operation} 요청을 DocuSign이 거부했습니다(${response.status}).`,
      );
    }
    return response;
  }

  private async resolveAccessToken(): Promise<string> {
    try {
      const value = this.accessToken ?? (await this.accessTokenResolver?.());
      return requiredText(value, 64 * 1024, "DocuSign access token");
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        "DocuSign 인증 정보를 확인할 수 없습니다.",
        { cause: error },
      );
    }
  }
}

async function jsonBody(
  response: Response,
  maximumBytes: number,
): Promise<Record<string, unknown>> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json") && !contentType.includes("+json")) {
    throw invalidResponse("DocuSign 응답이 JSON 형식이 아닙니다.");
  }
  try {
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await boundedBody(response, maximumBytes),
      ),
    );
    if (!isRecord(value)) throw new Error("response object missing");
    return value;
  } catch (error) {
    if (error instanceof LicenseSignatureProviderError) throw error;
    throw invalidResponse("DocuSign JSON 응답 계약이 올바르지 않습니다.", error);
  }
}

async function pdfBody(
  response: Response,
  maximumBytes: number,
  label: string,
): Promise<Uint8Array> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/pdf")) {
    throw invalidResponse(`${label} 응답이 PDF 형식이 아닙니다.`);
  }
  const bytes = await boundedBody(response, maximumBytes);
  if (
    bytes.byteLength < 5 ||
    Buffer.from(bytes.subarray(0, 5)).toString("ascii") !== "%PDF-"
  ) {
    throw invalidResponse(`${label} PDF signature가 올바르지 않습니다.`);
  }
  return bytes;
}

async function boundedBody(
  response: Response,
  maximumBytes: number,
): Promise<Uint8Array> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw invalidResponse("DocuSign 응답 크기 제한을 초과했습니다.");
  }
  if (!response.body) throw invalidResponse("DocuSign 응답 본문이 없습니다.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        throw invalidResponse("DocuSign 응답 크기 제한을 초과했습니다.");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function serviceUrl(value: string, requireHttps: boolean | undefined): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DocuSign REST base URL이 올바르지 않습니다.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "DocuSign REST base URL은 인증 정보, query, fragment가 없는 HTTP(S) URL이어야 합니다.",
    );
  }
  if (requireHttps && url.protocol !== "https:") {
    throw new Error("운영 DocuSign REST base URL은 HTTPS여야 합니다.");
  }
  return url;
}

function invalidResponse(message: string, cause?: unknown) {
  return new LicenseSignatureProviderError(
    "invalid_signature_provider_response",
    message,
    cause === undefined ? undefined : { cause },
  );
}

function requiredText(
  value: unknown,
  maximum: number,
  label: string,
): string {
  if (typeof value !== "string") throw new Error(`${label}가 없습니다.`);
  const normalized = value.trim();
  if (
    !normalized ||
    Buffer.byteLength(normalized, "utf8") > maximum ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return Number(value);
}

function integerInRange(
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return value;
}

function email(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)
  ) {
    throw new Error("DocuSign 서명자 이메일이 올바르지 않습니다.");
  }
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
