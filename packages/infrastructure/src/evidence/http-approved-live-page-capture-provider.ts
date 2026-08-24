import {
  WebCaptureFailure,
  type ApprovedLivePageCaptureProvider,
  type WebCaptureResult,
} from "@artist-guild/domain";

import {
  RuntimeSecretResolutionError,
  type RuntimeSecretResolver,
} from "../secrets/runtime-secret-resolver.js";

export interface HttpApprovedLivePageCaptureProviderOptions {
  allowInsecureHttp?: boolean;
  authToken?: string;
  maxResponseBytes?: number;
  timeoutMs?: number;
}

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const LIVE_CAPTURE_RESPONSE_TYPE =
  "application/vnd.artist-guild.live-capture+json";
const SENSITIVE_RESPONSE_HEADERS = new Set([
  "authentication-info",
  "authorization",
  "cookie",
  "proxy-authenticate",
  "proxy-authentication-info",
  "proxy-authorization",
  "set-cookie",
  "www-authenticate",
  "x-amz-security-token",
  "x-api-key",
  "x-auth-token",
]);
class BoundedResponseTooLargeError extends Error {}

export class HttpApprovedLivePageCaptureProvider
  implements ApprovedLivePageCaptureProvider
{
  private readonly authToken: string | undefined;
  private readonly endpoint: URL;
  private readonly maxResponseBytes: number;
  private readonly timeoutMs: number;

  constructor(
    endpoint: string,
    private readonly secrets: RuntimeSecretResolver,
    options: HttpApprovedLivePageCaptureProviderOptions = {},
  ) {
    this.endpoint = endpointUrl(endpoint, options.allowInsecureHttp === true);
    this.authToken = optionalToken(options.authToken);
    this.maxResponseBytes = positiveInteger(
      options.maxResponseBytes,
      80 * 1024 * 1024,
      "live-page capture 응답 크기",
    );
    this.timeoutMs = positiveInteger(
      options.timeoutMs,
      60_000,
      "live-page capture timeout",
    );
  }

  async capture(input: {
    sessionSecretReference: string;
    sourceUrl: string;
  }): Promise<WebCaptureResult> {
    const source = new URL(input.sourceUrl);
    let sessionMaterial: string;
    try {
      sessionMaterial = await this.secrets.resolve(input.sessionSecretReference);
    } catch (error) {
      if (error instanceof RuntimeSecretResolutionError) {
        throw new WebCaptureFailure(
          "live_capture_session_unavailable",
          "승인된 로그인 세션 자료를 확인할 수 없습니다.",
        );
      }
      throw error;
    }
    if (Buffer.byteLength(sessionMaterial, "utf8") > 64 * 1024) {
      throw new WebCaptureFailure(
        "live_capture_session_too_large",
        "로그인 세션 자료가 허용 크기를 초과했습니다.",
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref();
    let response: Response;
    try {
      const headers = new Headers({
        accept: LIVE_CAPTURE_RESPONSE_TYPE,
        "content-type": "application/json",
      });
      if (this.authToken) headers.set("authorization", `Bearer ${this.authToken}`);
      response = await fetch(this.endpoint, {
        body: JSON.stringify({
          approvedOrigin: source.origin,
          sessionMaterial,
          sourceUrl: source.toString(),
        }),
        headers,
        method: "POST",
        signal: controller.signal,
      });
    } catch (error) {
      throw new WebCaptureFailure(
        controller.signal.aborted
          ? "live_capture_timeout"
          : "live_capture_service_unavailable",
        controller.signal.aborted
          ? "live-page 캡처 처리 시간이 초과했습니다."
          : "live-page 캡처 서비스에 연결할 수 없습니다.",
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new WebCaptureFailure(
        "live_capture_rejected",
        `live-page 캡처 서비스가 요청을 거부했습니다: ${response.status}`,
      );
    }
    if (normalizeContentType(response.headers.get("content-type")) !== LIVE_CAPTURE_RESPONSE_TYPE) {
      await response.body?.cancel().catch(() => undefined);
      throw new WebCaptureFailure(
        "live_capture_invalid_response",
        "live-page 캡처 응답 형식이 올바르지 않습니다.",
      );
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > this.maxResponseBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new WebCaptureFailure(
        "live_capture_response_too_large",
        "live-page 캡처 응답이 허용 크기를 초과했습니다.",
      );
    }
    const bodyController = new AbortController();
    const bodyTimer = setTimeout(() => bodyController.abort(), this.timeoutMs);
    bodyTimer.unref();
    let responseBytes: Uint8Array;
    try {
      responseBytes = await readBoundedResponse(
        response,
        this.maxResponseBytes,
        bodyController.signal,
      );
    } catch (error) {
      throw new WebCaptureFailure(
        bodyController.signal.aborted
          ? "live_capture_timeout"
          : error instanceof BoundedResponseTooLargeError
            ? "live_capture_response_too_large"
          : "live_capture_invalid_response",
        bodyController.signal.aborted
          ? "live-page 캡처 응답 시간이 초과했습니다."
          : error instanceof BoundedResponseTooLargeError
            ? "live-page 캡처 응답이 허용 크기를 초과했습니다."
          : "live-page 캡처 응답을 읽을 수 없습니다.",
      );
    } finally {
      clearTimeout(bodyTimer);
    }
    const payload = liveCapturePayload(responseBytes);
    const finalUrl = requiredPayloadString(payload.finalUrl, "finalUrl", 4_096);
    let finalTarget: URL;
    try {
      finalTarget = new URL(finalUrl);
    } catch {
      throw new WebCaptureFailure(
        "live_capture_invalid_response",
        "live-page 캡처 최종 URL이 올바르지 않습니다.",
      );
    }
    if (
      finalTarget.origin !== source.origin ||
      finalTarget.username ||
      finalTarget.password
    ) {
      throw new WebCaptureFailure(
        "live_capture_origin_changed",
        "live-page 캡처가 승인되지 않은 origin으로 이동했습니다.",
      );
    }
    finalTarget.hash = "";

    const screenshot = decodedArtifact(payload.screenshotBase64, "screenshot", 16 * 1024 * 1024);
    if (
      screenshot.byteLength < PNG_SIGNATURE.byteLength ||
      PNG_SIGNATURE.some((value, index) => screenshot[index] !== value)
    ) {
      throw invalidLiveCapture("screenshot PNG가 올바르지 않습니다.");
    }
    const dom = decodedArtifact(payload.domBase64, "DOM", 8 * 1024 * 1024);
    try {
      const document = new TextDecoder("utf-8", { fatal: true }).decode(dom);
      if (!/(?:<!doctype\s+html|<html(?:\s|>))/iu.test(document.slice(0, 4_096))) {
        throw new Error("html root missing");
      }
    } catch {
      throw invalidLiveCapture("DOM이 올바른 UTF-8 문서가 아닙니다.");
    }
    const pdf = decodedArtifact(payload.pdfBase64, "PDF", 32 * 1024 * 1024);
    if (!hasPdfEnvelope(pdf)) {
      throw invalidLiveCapture("PDF 문서 경계가 올바르지 않습니다.");
    }
    const httpStatus = payloadInteger(payload.httpStatus, "httpStatus", 200, 299);
    const responseHeaders = canonicalResponseHeaders(
      payload.responseHeaders,
      finalTarget.toString(),
      httpStatus,
    );

    return {
      artifacts: [
        { bytes: dom, contentType: "text/html", kind: "dom" },
        { bytes: pdf, contentType: "application/pdf", kind: "pdf" },
        {
          bytes: responseHeaders,
          contentType: "application/json",
          kind: "response_headers",
        },
      ],
      browserRenderer: requiredPayloadString(
        payload.browserRenderer,
        "browserRenderer",
        200,
      ),
      bytes: screenshot,
      contentType: "image/png",
      finalUrl: finalTarget.toString(),
      httpStatus,
      screenshotHeight: payloadInteger(payload.screenshotHeight, "screenshotHeight", 1, 20_000),
      screenshotWidth: payloadInteger(payload.screenshotWidth, "screenshotWidth", 1, 3_840),
    };
  }
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (!response.body) throw new Error("response body missing");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const cancel = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new BoundedResponseTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
  if (signal.aborted) throw new Error("response aborted");
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function endpointUrl(value: string, allowInsecureHttp: boolean): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(value.trim());
  } catch {
    throw new Error("live-page capture service URL이 올바르지 않습니다.");
  }
  if (
    (endpoint.protocol !== "https:" && !(allowInsecureHttp && endpoint.protocol === "http:")) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  ) {
    throw new Error("live-page capture service URL은 HTTPS여야 합니다.");
  }
  return endpoint;
}

function normalizeContentType(value: null | string): string {
  return value?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function optionalToken(value: string | undefined): string | undefined {
  const token = value?.trim();
  if (value !== undefined && (!token || token.length > 4_096)) {
    throw new Error("live-page capture service 인증 토큰이 올바르지 않습니다.");
  }
  return token;
}

function positiveInteger(value: number | undefined, fallback: number, name: string): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < 1) {
    throw new Error(`${name}는 1 이상의 정수여야 합니다.`);
  }
  return resolved;
}

interface LiveCapturePayload {
  browserRenderer?: unknown;
  domBase64?: unknown;
  finalUrl?: unknown;
  httpStatus?: unknown;
  pdfBase64?: unknown;
  responseHeaders?: unknown;
  screenshotBase64?: unknown;
  screenshotHeight?: unknown;
  screenshotWidth?: unknown;
}

function liveCapturePayload(bytes: Uint8Array): LiveCapturePayload {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw invalidLiveCapture("JSON 본문이 올바르지 않습니다.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalidLiveCapture("JSON 객체가 필요합니다.");
  }
  return value as LiveCapturePayload;
}

function requiredPayloadString(value: unknown, name: string, maxLength: number): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > maxLength || /[\u0000-\u001f\u007f]/u.test(normalized)) {
    throw new WebCaptureFailure(
      "live_capture_invalid_response",
      `live-page 캡처 응답 ${name}이 올바르지 않습니다.`,
    );
  }
  return normalized;
}

function payloadInteger(
  input: unknown,
  name: string,
  minimum: number,
  maximum: number,
): number {
  const value = typeof input === "number" ? input : Number.NaN;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new WebCaptureFailure(
      "live_capture_invalid_response",
      `live-page 캡처 응답 ${name}이 올바르지 않습니다.`,
    );
  }
  return value;
}

function decodedArtifact(
  input: unknown,
  name: string,
  maximumBytes: number,
): Uint8Array {
  if (
    typeof input !== "string" ||
    input.length < 4 ||
    input.length > Math.ceil(maximumBytes / 3) * 4 + 4 ||
    input.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(input)
  ) {
    throw invalidLiveCapture(`${name} base64가 올바르지 않습니다.`);
  }
  const bytes = Uint8Array.from(Buffer.from(input, "base64"));
  if (bytes.byteLength < 1 || bytes.byteLength > maximumBytes) {
    throw invalidLiveCapture(`${name} 크기가 허용 범위를 벗어났습니다.`);
  }
  return bytes;
}

function hasPdfEnvelope(bytes: Uint8Array): boolean {
  if (
    bytes.byteLength < 8 ||
    String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-"
  ) {
    return false;
  }
  const tail = new TextDecoder("latin1").decode(bytes.slice(-1024));
  return /%%EOF[\t\n\f\r ]*$/u.test(tail);
}

function canonicalResponseHeaders(
  input: unknown,
  finalUrl: string,
  httpStatus: number,
): Uint8Array {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw invalidLiveCapture("responseHeaders 객체가 필요합니다.");
  }
  const safeHeaders = Object.create(null) as Record<string, string[]>;
  const redactedHeaderNames: string[] = [];
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > 200) {
    throw invalidLiveCapture("responseHeaders 개수가 허용 범위를 초과했습니다.");
  }
  for (const [rawName, rawValues] of entries) {
    const name = rawName.trim().toLowerCase();
    if (!/^[a-z0-9!#$%&'*+.^_`|~-]{1,100}$/u.test(name)) {
      throw invalidLiveCapture("responseHeaders 이름이 올바르지 않습니다.");
    }
    if (Object.hasOwn(safeHeaders, name) || redactedHeaderNames.includes(name)) {
      throw invalidLiveCapture("responseHeaders 이름이 중복되었습니다.");
    }
    if (SENSITIVE_RESPONSE_HEADERS.has(name)) {
      redactedHeaderNames.push(name);
      continue;
    }
    const values = Array.isArray(rawValues) ? rawValues : [rawValues];
    if (
      values.length < 1 ||
      values.length > 50 ||
      values.some(
        (value) =>
          typeof value !== "string" ||
          value.length > 8_192 ||
          /[\u0000-\u0008\u000a-\u001f\u007f]/u.test(value),
      )
    ) {
      throw invalidLiveCapture(`responseHeaders ${name} 값이 올바르지 않습니다.`);
    }
    safeHeaders[name] = (values as string[]).slice().sort();
  }
  const bytes = new TextEncoder().encode(`${JSON.stringify({
    finalUrl,
    headers: Object.fromEntries(
      Object.entries(safeHeaders).sort(([left], [right]) => left.localeCompare(right)),
    ),
    httpStatus,
    redactedHeaderNames: [...new Set(redactedHeaderNames)].sort(),
  })}\n`);
  if (bytes.byteLength > 256 * 1024) {
    throw invalidLiveCapture("responseHeaders 증거가 허용 크기를 초과했습니다.");
  }
  return bytes;
}

function invalidLiveCapture(message: string): WebCaptureFailure {
  return new WebCaptureFailure(
    "live_capture_invalid_response",
    `live-page 캡처 응답 ${message}`,
  );
}
