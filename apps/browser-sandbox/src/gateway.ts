import {
  createServer,
  request as createUpstreamRequest,
  type IncomingHttpHeaders,
  type Server,
} from "node:http";

export interface BrowserSandboxGatewayOptions {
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
  "x-browser-renderer",
  "x-content-type-options",
  "x-screenshot-height",
  "x-screenshot-width",
]);

export function createBrowserSandboxGateway(
  options: BrowserSandboxGatewayOptions,
): Server {
  const upstreamHost = validateHostname(options.upstreamHost);
  const upstreamPort = integerInRange(
    options.upstreamPort,
    1,
    65_535,
    "Browser sandbox upstream port",
  );
  const timeoutMs = positiveInteger(
    options.requestTimeoutMs,
    45_000,
    "Browser sandbox gateway timeout",
  );
  const onError = options.onError ?? (() => undefined);
  const server = createServer((incoming, response) => {
    const routeAllowed =
      (incoming.method === "GET" && incoming.url === "/health") ||
      (incoming.method === "POST" && incoming.url === "/v1/render");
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
          forwardHeaders(upstreamResponse.headers, RESPONSE_HEADERS),
        );
        upstreamResponse.pipe(response);
      },
    );
    upstream.setTimeout(timeoutMs, () => {
      upstream.destroy(new Error("Browser sandbox upstream timeout"));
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
    incoming.on("aborted", () => upstream.destroy());
    incoming.pipe(upstream);
  });
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 32;
  server.maxRequestsPerSocket = 100;
  server.requestTimeout = timeoutMs;
  return server;
}

function forwardRequestHeaders(
  headers: IncomingHttpHeaders,
  host: string,
  port: number,
): IncomingHttpHeaders {
  return {
    host: `${host}:${port}`,
    ...forwardHeaders(headers, REQUEST_HEADERS),
  };
}

function forwardHeaders(
  headers: IncomingHttpHeaders,
  allowlist: ReadonlySet<string>,
): IncomingHttpHeaders {
  const forwarded: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (allowlist.has(name) && value !== undefined) {
      forwarded[name] = value;
    }
  }
  return forwarded;
}

function validateHostname(value: string): string {
  const hostname = value.trim();
  if (!/^[A-Za-z0-9.-]{1,253}$/u.test(hostname)) {
    throw new Error("Browser sandbox upstream hostname이 올바르지 않습니다.");
  }
  return hostname;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  return integerInRange(value ?? fallback, 1, Number.MAX_SAFE_INTEGER, name);
}

function integerInRange(
  value: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name}가 올바르지 않습니다.`);
  }
  return value;
}
