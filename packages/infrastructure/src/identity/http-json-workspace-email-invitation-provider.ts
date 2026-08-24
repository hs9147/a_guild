import {
  WorkspaceEmailInvitationProviderError,
  type SendWorkspaceEmailInvitationInput,
  type SendWorkspaceEmailInvitationResult,
  type WorkspaceEmailInvitationProvider,
} from "@artist-guild/domain";

export interface HttpJsonWorkspaceEmailInvitationProviderOptions {
  authToken?: string;
  authTokenResolver?: () => Promise<string>;
  fetchImplementation?: typeof fetch;
  requireAuthToken?: boolean;
  requireHttps?: boolean;
  timeoutMs?: number;
}

export class HttpJsonWorkspaceEmailInvitationProvider
  implements WorkspaceEmailInvitationProvider
{
  readonly providerId: string;
  private readonly authToken?: string;
  private readonly authTokenResolver: (() => Promise<string>) | undefined;
  private readonly endpoint: URL;
  private readonly fetchImplementation: typeof fetch;
  private readonly timeoutMs: number;

  constructor(
    providerId: string,
    endpoint: string,
    options: HttpJsonWorkspaceEmailInvitationProviderOptions = {},
  ) {
    this.providerId = required(providerId, "이메일 초대 공급자", 100);
    this.endpoint = providerUrl(endpoint, options.requireHttps);
    const authToken = options.authToken?.trim();
    if (authToken && options.authTokenResolver) {
      throw new Error(
        "이메일 초대 공급자 인증 token과 resolver는 동시에 설정할 수 없습니다.",
      );
    }
    if (options.requireAuthToken && !authToken && !options.authTokenResolver) {
      throw new Error("운영 이메일 초대 공급자 인증 token이 필요합니다.");
    }
    if (authToken) this.authToken = authToken;
    this.authTokenResolver = options.authTokenResolver;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.timeoutMs = bounded(options.timeoutMs, 30_000, 100, 120_000);
  }

  async send(
    input: SendWorkspaceEmailInvitationInput,
  ): Promise<SendWorkspaceEmailInvitationResult> {
    let response: Response;
    try {
      response = await this.fetchImplementation(this.endpoint, {
        body: JSON.stringify(input),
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
      if (error instanceof WorkspaceEmailInvitationProviderError) throw error;
      throw new WorkspaceEmailInvitationProviderError(
        "provider_unavailable",
        error instanceof Error
          ? `이메일 초대 공급자 호출 실패: ${error.name}`
          : "이메일 초대 공급자 호출 실패",
      );
    }
    if (!response.ok) {
      throw new WorkspaceEmailInvitationProviderError(
        "provider_rejected",
        `이메일 초대 공급자가 요청을 거부했습니다(${response.status}).`,
      );
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("application/json") && !contentType.includes("+json")) {
      throw new WorkspaceEmailInvitationProviderError(
        "invalid_provider_response",
        "이메일 초대 공급자 응답이 JSON 형식이 아닙니다.",
      );
    }
    try {
      const text = await boundedResponseText(response, 64 * 1024);
      const body = JSON.parse(text) as unknown;
      if (!isRecord(body)) throw new Error("invalid response");
      const providerMessageId = required(
        typeof body.providerMessageId === "string"
          ? body.providerMessageId
          : "",
        "이메일 초대 공급자 message ID",
        500,
      );
      if (typeof body.sentAt !== "string") throw new Error("sentAt missing");
      const sentAt = new Date(body.sentAt);
      if (Number.isNaN(sentAt.getTime())) throw new Error("sentAt invalid");
      return { providerMessageId, sentAt: sentAt.toISOString() };
    } catch (error) {
      if (error instanceof WorkspaceEmailInvitationProviderError) throw error;
      throw new WorkspaceEmailInvitationProviderError(
        "invalid_provider_response",
        "이메일 초대 공급자 응답 계약이 올바르지 않습니다.",
      );
    }
  }

  private async authorizationHeaders(): Promise<Record<string, string>> {
    let token = this.authToken;
    if (this.authTokenResolver) {
      try {
        token = (await this.authTokenResolver()).trim();
      } catch {
        throw new WorkspaceEmailInvitationProviderError(
          "provider_auth_unavailable",
          "이메일 초대 공급자 인증 정보를 확인할 수 없습니다.",
        );
      }
    }
    if (!token) return {};
    if (/[\u0000-\u001f\u007f]/u.test(token)) {
      throw new WorkspaceEmailInvitationProviderError(
        "provider_auth_unavailable",
        "이메일 초대 공급자 인증 정보가 올바르지 않습니다.",
      );
    }
    return { authorization: `Bearer ${token}` };
  }
}

function providerUrl(value: string, requireHttps = false): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("이메일 초대 공급자 URL이 올바르지 않습니다.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    (requireHttps && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error("이메일 초대 공급자 URL 보안 정책을 충족하지 않습니다.");
  }
  return url;
}

async function boundedResponseText(
  response: Response,
  maximumBytes: number,
): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new Error("provider response too large");
  }
  if (!response.body) throw new Error("provider response body missing");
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
        throw new Error("provider response too large");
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
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function required(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximum ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function bounded(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum) {
    throw new Error("이메일 초대 공급자 timeout이 올바르지 않습니다.");
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
