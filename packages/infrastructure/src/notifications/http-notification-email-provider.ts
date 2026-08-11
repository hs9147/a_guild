import {
  NotificationEmailProviderError,
  type NotificationEmailProvider,
  type SendNotificationEmailInput,
  type SendNotificationEmailResult,
} from "@artist-guild/domain";

export interface HttpNotificationEmailProviderOptions {
  authToken?: string;
  fetchImplementation?: typeof fetch;
  timeoutMs?: number;
}

export class HttpNotificationEmailProvider
  implements NotificationEmailProvider
{
  readonly providerId = "http-json-v1";
  private readonly authToken?: string;
  private readonly fetchImplementation: typeof fetch;
  private readonly timeoutMs: number;
  private readonly url: URL;

  constructor(
    endpoint: string,
    options: HttpNotificationEmailProviderOptions = {},
  ) {
    try {
      this.url = new URL(endpoint);
    } catch {
      throw new Error("알림 이메일 공급자 URL이 올바르지 않습니다.");
    }
    if (this.url.protocol !== "https:" && this.url.protocol !== "http:") {
      throw new Error("알림 이메일 공급자는 HTTP(S) URL이어야 합니다.");
    }
    const authToken = options.authToken?.trim();
    if (authToken) this.authToken = authToken;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    if (
      !Number.isSafeInteger(this.timeoutMs) ||
      this.timeoutMs < 100 ||
      this.timeoutMs > 120_000
    ) {
      throw new Error("알림 이메일 공급자 timeout이 올바르지 않습니다.");
    }
  }

  async send(
    input: SendNotificationEmailInput,
  ): Promise<SendNotificationEmailResult> {
    let response: Response;
    try {
      response = await this.fetchImplementation(this.url, {
        body: JSON.stringify({
          body: input.body,
          idempotencyKey: input.idempotencyKey,
          notificationId: input.notificationId,
          subject: input.subject,
          to: input.to,
          workspaceId: input.workspaceId,
        }),
        headers: {
          "content-type": "application/json",
          ...(this.authToken
            ? { authorization: `Bearer ${this.authToken}` }
            : {}),
        },
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new NotificationEmailProviderError(
        "provider_unavailable",
        error instanceof Error
          ? `알림 이메일 공급자 호출 실패: ${error.name}`
          : "알림 이메일 공급자 호출 실패",
      );
    }
    if (!response.ok) {
      throw new NotificationEmailProviderError(
        "provider_rejected",
        `알림 이메일 공급자가 요청을 거부했습니다(${response.status}).`,
      );
    }
    let body: unknown;
    try {
      body = JSON.parse(await boundedResponseText(response, 64 * 1024));
    } catch {
      throw new NotificationEmailProviderError(
        "invalid_provider_response",
        "알림 이메일 공급자 응답이 JSON이 아닙니다.",
      );
    }
    if (!isRecord(body) || typeof body.providerMessageId !== "string") {
      throw new NotificationEmailProviderError(
        "invalid_provider_response",
        "알림 이메일 공급자 메시지 식별자가 없습니다.",
      );
    }
    const providerMessageId = body.providerMessageId.trim();
    if (!providerMessageId || providerMessageId.length > 500) {
      throw new NotificationEmailProviderError(
        "invalid_provider_response",
        "알림 이메일 공급자 메시지 식별자가 올바르지 않습니다.",
      );
    }
    const sentAt =
      typeof body.sentAt === "string" ? new Date(body.sentAt) : new Date();
    if (Number.isNaN(sentAt.getTime())) {
      throw new NotificationEmailProviderError(
        "invalid_provider_response",
        "알림 이메일 공급자 발송 시각이 올바르지 않습니다.",
      );
    }
    return { providerMessageId, sentAt: sentAt.toISOString() };
  }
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
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes > maximumBytes) {
        await reader.cancel();
        throw new Error("provider response too large");
      }
      text += decoder.decode(result.value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
