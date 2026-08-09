import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import {
  BrowserScreenshotRenderFailure,
  type BrowserScreenshotRenderer,
} from "@artist-guild/domain";

export interface BrowserSandboxServerOptions {
  authToken?: string;
  maxConcurrency?: number;
  maxInputBytes?: number;
  onError?: (error: unknown) => void;
  renderer: BrowserScreenshotRenderer;
  requestTimeoutMs?: number;
}

class RequestTooLargeError extends Error {}
const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export class BrowserSandboxRequestHandler {
  private activeRequests = 0;
  private readonly authToken: string | undefined;
  private readonly maxConcurrency: number;
  private readonly maxInputBytes: number;
  private readonly onError: (error: unknown) => void;

  constructor(private readonly options: BrowserSandboxServerOptions) {
    this.authToken = optionalToken(options.authToken);
    this.maxConcurrency = positiveInteger(
      options.maxConcurrency,
      1,
      "Browser sandbox 동시 요청 수",
    );
    this.maxInputBytes = positiveInteger(
      options.maxInputBytes,
      2 * 1024 * 1024,
      "Browser sandbox 입력 크기",
    );
    this.onError = options.onError ?? (() => undefined);
  }

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    securityHeaders(response);

    if (request.method === "GET" && request.url === "/health") {
      sendJson(response, 200, {
        activeRequests: this.activeRequests,
        maxConcurrency: this.maxConcurrency,
        status: "ok",
      });
      return;
    }
    if (request.method !== "POST" || request.url !== "/v1/render") {
      response.setHeader("allow", "GET, POST");
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    if (!this.isAuthorized(request.headers.authorization)) {
      response.setHeader(
        "www-authenticate",
        'Bearer realm="browser-sandbox"',
      );
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }
    const contentType = normalizeContentType(
      request.headers["content-type"],
    );
    if (
      contentType !== "text/html" &&
      contentType !== "application/xhtml+xml"
    ) {
      sendJson(response, 415, { error: "unsupported_media_type" });
      return;
    }
    const declaredLength = Number(request.headers["content-length"]);
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > this.maxInputBytes
    ) {
      request.resume();
      sendJson(response, 413, { error: "browser_input_too_large" });
      return;
    }
    if (this.activeRequests >= this.maxConcurrency) {
      response.setHeader("retry-after", "1");
      sendJson(response, 503, { error: "capacity_exhausted" });
      return;
    }

    this.activeRequests += 1;
    try {
      const source = await readBoundedRequest(
        request,
        this.maxInputBytes,
      );
      const result = await this.options.renderer.render(
        contentType,
        source,
      );
      if (
        result.bytes.byteLength < PNG_SIGNATURE.byteLength ||
        PNG_SIGNATURE.some(
          (value, index) => result.bytes[index] !== value,
        ) ||
        !Number.isSafeInteger(result.height) ||
        result.height < 1 ||
        !Number.isSafeInteger(result.width) ||
        result.width < 1 ||
        !result.browserRenderer.trim()
      ) {
        throw new Error("Browser sandbox renderer 결과가 올바르지 않습니다.");
      }
      response.setHeader(
        "content-length",
        result.bytes.byteLength.toString(),
      );
      response.setHeader("content-type", "image/png");
      response.setHeader("x-browser-renderer", result.browserRenderer);
      response.setHeader("x-screenshot-height", result.height.toString());
      response.setHeader("x-screenshot-width", result.width.toString());
      response.writeHead(200);
      response.end(Buffer.from(result.bytes));
    } catch (error) {
      if (error instanceof RequestTooLargeError) {
        sendJson(response, 413, { error: "browser_input_too_large" });
      } else if (error instanceof BrowserScreenshotRenderFailure) {
        sendJson(response, 422, { error: error.code });
      } else {
        this.onError(error);
        if (!response.destroyed && !response.writableEnded) {
          sendJson(response, 500, { error: "browser_render_failed" });
        }
      }
    } finally {
      this.activeRequests -= 1;
    }
  }

  private isAuthorized(value: string | undefined): boolean {
    if (!this.authToken) return true;
    if (!value?.startsWith("Bearer ")) return false;
    const actual = Buffer.from(value.slice("Bearer ".length));
    const expected = Buffer.from(this.authToken);
    return (
      actual.byteLength === expected.byteLength &&
      timingSafeEqual(actual, expected)
    );
  }
}

export function createBrowserSandboxServer(
  options: BrowserSandboxServerOptions,
): Server {
  const handler = new BrowserSandboxRequestHandler(options);
  const server = createServer((request, response) => {
    void handler.handle(request, response);
  });
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 32;
  server.maxRequestsPerSocket = 100;
  server.requestTimeout = positiveInteger(
    options.requestTimeoutMs,
    30_000,
    "Browser sandbox HTTP timeout",
  );
  return server;
}

async function readBoundedRequest(
  request: IncomingMessage,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    totalBytes += bytes.byteLength;
    if (totalBytes > maxBytes) {
      throw new RequestTooLargeError();
    }
    chunks.push(bytes);
  }
  return Uint8Array.from(Buffer.concat(chunks));
}

function securityHeaders(response: ServerResponse): void {
  response.setHeader("cache-control", "no-store");
  response.setHeader("connection", "close");
  response.setHeader("x-content-type-options", "nosniff");
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  const payload = JSON.stringify(body);
  response.setHeader("content-length", Buffer.byteLength(payload).toString());
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.writeHead(status);
  response.end(payload);
}

function normalizeContentType(value: string | undefined):
  | "application/xhtml+xml"
  | "text/html"
  | "" {
  const normalized = value?.split(";", 1)[0]?.trim().toLowerCase();
  return normalized === "text/html" || normalized === "application/xhtml+xml"
    ? normalized
    : "";
}

function optionalToken(value: string | undefined): string | undefined {
  const token = value?.trim();
  if (value !== undefined && (!token || token.length > 4_096)) {
    throw new Error("Browser sandbox 인증 토큰이 올바르지 않습니다.");
  }
  return token;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < 1) {
    throw new Error(`${name}는 1 이상의 정수여야 합니다.`);
  }
  return resolved;
}
