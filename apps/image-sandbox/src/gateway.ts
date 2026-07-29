import {
  createServer,
  request as createUpstreamRequest,
  type IncomingHttpHeaders,
  type Server,
} from "node:http";

export interface ImageSandboxGatewayOptions {
  onError?: (error: unknown) => void;
  requestTimeoutMs?: number;
  upstreamHost: string;
  upstreamPort: number;
}

const REQUEST_HEADERS = new Set([
  "accept",
  "authorization",
  "content-length",
  "content-type",
]);
const RESPONSE_HEADERS = new Set([
  "cache-control",
  "connection",
  "content-length",
  "content-type",
  "retry-after",
  "www-authenticate",
  "x-content-type-options",
  "x-derivative-height",
  "x-derivative-processor",
  "x-derivative-width",
]);

export function createImageSandboxGateway(
  options: ImageSandboxGatewayOptions,
): Server {
  const upstreamHost = validateHostname(options.upstreamHost);
  const upstreamPort = integerInRange(
    options.upstreamPort,
    1,
    65_535,
    "Image sandbox upstream port",
  );
  const requestTimeoutMs = positiveInteger(
    options.requestTimeoutMs,
    60_000,
    "Image sandbox gateway timeout",
  );
  const onError = options.onError ?? (() => undefined);
  const server = createServer((incoming, response) => {
    const routeAllowed =
      (incoming.method === "GET" &&
        incoming.url === "/health") ||
      (incoming.method === "POST" &&
        incoming.url === "/v1/derive");

    if (!routeAllowed) {
      response.writeHead(404, {
        "cache-control": "no-store",
        connection: "close",
        "content-type": "application/json; charset=utf-8",
        "x-content-type-options": "nosniff",
      });
      response.end('{"error":"not_found"}');
      return;
    }

    const upstream = createUpstreamRequest(
      {
        headers: forwardRequestHeaders(
          incoming.headers,
          upstreamHost,
          upstreamPort,
        ),
        host: upstreamHost,
        method: incoming.method,
        path: incoming.url,
        port: upstreamPort,
      },
      (upstreamResponse) => {
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          forwardResponseHeaders(upstreamResponse.headers),
        );
        upstreamResponse.pipe(response);
      },
    );

    upstream.setTimeout(requestTimeoutMs, () => {
      upstream.destroy(
        new Error("Image sandbox upstream 요청 시간이 초과했습니다."),
      );
    });
    upstream.on("error", (error) => {
      onError(error);

      if (!response.headersSent) {
        response.writeHead(502, {
          "cache-control": "no-store",
          connection: "close",
          "content-type": "application/json; charset=utf-8",
          "x-content-type-options": "nosniff",
        });
        response.end('{"error":"upstream_unavailable"}');
      } else {
        response.destroy(error);
      }
    });
    incoming.on("aborted", () => {
      upstream.destroy(
        new Error(
          "Image sandbox gateway client가 연결을 종료했습니다.",
        ),
      );
    });
    incoming.pipe(upstream);
  });

  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 32;
  server.maxRequestsPerSocket = 100;
  server.requestTimeout = requestTimeoutMs;
  return server;
}

function forwardRequestHeaders(
  headers: IncomingHttpHeaders,
  upstreamHost: string,
  upstreamPort: number,
): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = {
    host: `${upstreamHost}:${upstreamPort}`,
  };

  for (const [name, value] of Object.entries(headers)) {
    if (REQUEST_HEADERS.has(name) && value !== undefined) {
      forwarded[name] = value;
    }
  }

  return forwarded;
}

function forwardResponseHeaders(
  headers: IncomingHttpHeaders,
): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = {};

  for (const [name, value] of Object.entries(headers)) {
    if (RESPONSE_HEADERS.has(name) && value !== undefined) {
      forwarded[name] = value;
    }
  }

  return forwarded;
}

function validateHostname(value: string): string {
  const hostname = value.trim();

  if (
    hostname.length === 0 ||
    hostname.length > 253 ||
    !/^[a-zA-Z0-9.-]+$/.test(hostname)
  ) {
    throw new Error(
      "Image sandbox upstream hostname이 올바르지 않습니다.",
    );
  }

  return hostname;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  return integerInRange(
    value ?? fallback,
    1,
    Number.MAX_SAFE_INTEGER,
    name,
  );
}

function integerInRange(
  value: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(
      `${name}는 ${minimum} 이상 ${maximum} 이하여야 합니다.`,
    );
  }

  return value;
}
