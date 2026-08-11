import type {
  ImportMonitoringProviderBillingExportRowRequest,
} from "@artist-guild/contracts";
import {
  MonitoringProviderBillingFetchError,
  type FetchMonitoringProviderBillingExportInput,
  type MonitoringProviderBillingExport,
  type MonitoringProviderBillingExportProvider,
} from "@artist-guild/domain";

export interface HttpJsonMonitoringProviderBillingExportProviderOptions {
  authToken?: string;
  fetchImplementation?: typeof fetch;
  maximumResponseBytes?: number;
  maximumSourceBytes?: number;
  timeoutMs?: number;
}

export class HttpJsonMonitoringProviderBillingExportProvider
  implements MonitoringProviderBillingExportProvider
{
  readonly providerId: string;
  private readonly authToken?: string;
  private readonly endpoint: URL;
  private readonly fetchImplementation: typeof fetch;
  private readonly maximumResponseBytes: number;
  private readonly maximumSourceBytes: number;
  private readonly timeoutMs: number;

  constructor(
    providerId: string,
    endpoint: string,
    options: HttpJsonMonitoringProviderBillingExportProviderOptions = {},
  ) {
    this.providerId = requiredText(providerId, "청구 공급자", 100);
    try {
      this.endpoint = new URL(endpoint);
    } catch {
      throw new Error("청구 export 공급자 URL이 올바르지 않습니다.");
    }
    if (
      this.endpoint.protocol !== "https:" &&
      this.endpoint.protocol !== "http:"
    ) {
      throw new Error("청구 export 공급자는 HTTP(S) URL이어야 합니다.");
    }
    const authToken = options.authToken?.trim();
    if (authToken) this.authToken = authToken;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.maximumSourceBytes = boundedInteger(
      options.maximumSourceBytes,
      10 * 1024 * 1024,
      1,
      100 * 1024 * 1024,
      "청구 export 원문 최대 크기",
    );
    this.maximumResponseBytes = boundedInteger(
      options.maximumResponseBytes,
      Math.ceil(this.maximumSourceBytes * 4 / 3) + 1024 * 1024,
      1,
      150 * 1024 * 1024,
      "청구 export 공급자 응답 최대 크기",
    );
    this.timeoutMs = boundedInteger(
      options.timeoutMs,
      30_000,
      100,
      120_000,
      "청구 export 공급자 timeout",
    );
  }

  async fetch(
    input: FetchMonitoringProviderBillingExportInput,
  ): Promise<MonitoringProviderBillingExport> {
    let response: Response;
    try {
      response = await this.fetchImplementation(this.endpoint, {
        body: JSON.stringify({
          periodEndedAt: input.periodEndedAt,
          periodStartedAt: input.periodStartedAt,
          workspaceId: input.workspaceId,
        }),
        headers: {
          accept: "application/json",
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
      throw new MonitoringProviderBillingFetchError(
        "provider_unavailable",
        error instanceof Error
          ? `청구 export 공급자 호출 실패: ${error.name}`
          : "청구 export 공급자 호출 실패",
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new MonitoringProviderBillingFetchError(
        "provider_rejected",
        `청구 export 공급자가 요청을 거부했습니다(${response.status}).`,
      );
    }
    const responseContentType =
      response.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      !responseContentType.includes("application/json") &&
      !responseContentType.includes("+json")
    ) {
      throw new MonitoringProviderBillingFetchError(
        "invalid_provider_response",
        "청구 export 공급자 응답이 JSON 형식이 아닙니다.",
      );
    }

    let parsed: unknown;
    try {
      const bytes = await boundedResponseBytes(
        response,
        this.maximumResponseBytes,
      );
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (error) {
      throw new MonitoringProviderBillingFetchError(
        "invalid_provider_response",
        "청구 export 공급자 응답을 읽을 수 없습니다.",
        { cause: error },
      );
    }

    try {
      return parseExport(parsed, this.maximumSourceBytes);
    } catch (error) {
      throw new MonitoringProviderBillingFetchError(
        "invalid_provider_response",
        "청구 export 공급자 응답 계약이 올바르지 않습니다.",
        { cause: error },
      );
    }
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

function parseExport(
  value: unknown,
  maximumSourceBytes: number,
): MonitoringProviderBillingExport {
  if (!isRecord(value) || !isRecord(value.source)) {
    throw new Error("response shape invalid");
  }
  const periodStartedAt = stringValue(value.periodStartedAt);
  const periodEndedAt = stringValue(value.periodEndedAt);
  const sourceReference = stringValue(value.source.reference);
  const sourceContentType = stringValue(value.source.contentType);
  const contentBase64 = stringValue(value.source.contentBase64);
  if (!Array.isArray(value.rows) || value.rows.length > 1_000) {
    throw new Error("rows invalid");
  }
  const sourceBytes = decodeBase64(contentBase64, maximumSourceBytes);

  return {
    periodEndedAt,
    periodStartedAt,
    rows: value.rows.map(parseRow),
    sourceBytes,
    sourceContentType,
    sourceReference,
  };
}

function parseRow(value: unknown): ImportMonitoringProviderBillingExportRowRequest {
  if (!isRecord(value)) throw new Error("row invalid");
  const row: ImportMonitoringProviderBillingExportRowRequest = {
    amountMicros: stringValue(value.amountMicros),
    billableUnits: numberValue(value.billableUnits),
    currency: stringValue(value.currency),
    providerReference: stringValue(value.providerReference),
  };
  if (value.providerRequestId !== undefined) {
    row.providerRequestId = stringValue(value.providerRequestId);
  }
  if (value.usageEndedAt !== undefined) {
    row.usageEndedAt = stringValue(value.usageEndedAt);
  }
  if (value.usageStartedAt !== undefined) {
    row.usageStartedAt = stringValue(value.usageStartedAt);
  }
  return row;
}

function decodeBase64(value: string, maximumBytes: number): Uint8Array {
  if (
    !value ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)
  ) {
    throw new Error("source base64 invalid");
  }
  const bytes = Buffer.from(value, "base64");
  if (
    bytes.byteLength < 1 ||
    bytes.byteLength > maximumBytes ||
    bytes.toString("base64") !== value
  ) {
    throw new Error("source bytes invalid");
  }
  return Uint8Array.from(bytes);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  if (typeof value !== "string") throw new Error("string missing");
  return value;
}

function numberValue(value: unknown): number {
  if (typeof value !== "number") throw new Error("number missing");
  return value;
}

function requiredText(
  value: string,
  label: string,
  maximumLength: number,
): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximumLength ||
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
