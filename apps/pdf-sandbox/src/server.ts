import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import type { VaultFormatValidator } from "@artist-guild/domain";

export interface PdfSandboxServerOptions {
  authToken?: string;
  maxConcurrency?: number;
  onError?: (error: unknown) => void;
  requestTimeoutMs?: number;
  validator: VaultFormatValidator;
}

interface ResolvedOptions {
  authToken: string | undefined;
  maxConcurrency: number;
  onError: (error: unknown) => void;
  validator: VaultFormatValidator;
}

export class PdfSandboxRequestHandler {
  private activeRequests = 0;
  private readonly options: ResolvedOptions;

  constructor(options: PdfSandboxServerOptions) {
    if (options.validator.contentType !== "application/pdf") {
      throw new Error(
        "PDF sandbox에는 application/pdf validator가 필요합니다.",
      );
    }

    this.options = {
      authToken: optionalToken(options.authToken),
      maxConcurrency: positiveInteger(
        options.maxConcurrency,
        1,
        "PDF sandbox 동시 요청 수",
      ),
      onError: options.onError ?? (() => undefined),
      validator: options.validator,
    };
  }

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    applySecurityHeaders(response);

    if (request.method === "GET" && request.url === "/health") {
      sendJson(response, 200, {
        activeRequests: this.activeRequests,
        maxConcurrency: this.options.maxConcurrency,
        status: "ok",
      });
      return;
    }

    if (
      request.method !== "POST" ||
      request.url !== "/v1/validate"
    ) {
      response.setHeader("allow", "GET, POST");
      response.setHeader("connection", "close");
      sendJson(response, 404, {
        error: "not_found",
      });
      return;
    }

    if (!this.isAuthorized(request.headers.authorization)) {
      response.setHeader("connection", "close");
      response.setHeader(
        "www-authenticate",
        'Bearer realm="pdf-sandbox"',
      );
      sendJson(response, 401, {
        error: "unauthorized",
      });
      return;
    }

    if (!isPdfContentType(request.headers["content-type"])) {
      response.setHeader("connection", "close");
      sendJson(response, 415, {
        error: "unsupported_media_type",
      });
      return;
    }

    if (this.activeRequests >= this.options.maxConcurrency) {
      response.setHeader("connection", "close");
      response.setHeader("retry-after", "1");
      sendJson(response, 503, {
        error: "capacity_exhausted",
      });
      return;
    }

    this.activeRequests += 1;

    try {
      const result = await this.options.validator.validate(
        requestBytes(request),
      );
      sendJson(response, 200, result);
    } catch (error) {
      this.options.onError(error);

      if (!response.destroyed && !response.writableEnded) {
        response.setHeader("connection", "close");
        sendJson(response, 500, {
          error: "validation_failed",
        });
      }
    } finally {
      this.activeRequests -= 1;
    }
  }

  private isAuthorized(
    authorization: string | undefined,
  ): boolean {
    const expectedToken = this.options.authToken;

    if (!expectedToken) {
      return true;
    }

    const prefix = "Bearer ";

    if (!authorization?.startsWith(prefix)) {
      return false;
    }

    const actual = Buffer.from(authorization.slice(prefix.length));
    const expected = Buffer.from(expectedToken);

    return (
      actual.byteLength === expected.byteLength &&
      timingSafeEqual(actual, expected)
    );
  }
}

export function createPdfSandboxServer(
  options: PdfSandboxServerOptions,
): Server {
  const handler = new PdfSandboxRequestHandler(options);
  const server = createServer((request, response) => {
    void handler.handle(request, response);
  });

  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 32;
  server.maxRequestsPerSocket = 100;
  server.requestTimeout = positiveInteger(
    options.requestTimeoutMs,
    45_000,
    "PDF sandbox HTTP 요청 timeout",
  );

  return server;
}

function applySecurityHeaders(response: ServerResponse): void {
  response.setHeader("cache-control", "no-store");
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("x-content-type-options", "nosniff");
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  body: Record<string, unknown>,
): void {
  const payload = JSON.stringify(body);

  response.setHeader(
    "content-length",
    Buffer.byteLength(payload).toString(),
  );
  response.writeHead(statusCode);
  response.end(payload);
}

async function* requestBytes(
  request: IncomingMessage,
): AsyncIterable<Uint8Array> {
  for await (const chunk of request) {
    yield typeof chunk === "string"
      ? Buffer.from(chunk)
      : new Uint8Array(
          chunk.buffer,
          chunk.byteOffset,
          chunk.byteLength,
        );
  }
}

function isPdfContentType(
  value: string | undefined,
): boolean {
  return value?.split(";", 1)[0]?.trim().toLowerCase() ===
    "application/pdf";
}

function optionalToken(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const token = value.trim();

  if (token.length === 0 || token.length > 4_096) {
    throw new Error("PDF sandbox 인증 토큰이 올바르지 않습니다.");
  }

  return token;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  const resolved = value ?? fallback;

  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    throw new Error(`${name}는 1 이상의 정수여야 합니다.`);
  }

  return resolved;
}
