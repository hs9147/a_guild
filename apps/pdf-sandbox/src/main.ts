import { PdfSandboxValidator } from "@artist-guild/infrastructure";

import { createPdfSandboxServer } from "./server.js";

const host = process.env.PDF_SANDBOX_HOST ?? "127.0.0.1";
const port = integerInRange(
  process.env.PDF_SANDBOX_PORT,
  4_100,
  1,
  65_535,
  "PDF_SANDBOX_PORT",
);
const authToken = process.env.PDF_SANDBOX_AUTH_TOKEN?.trim();
const maxConcurrency = positiveInteger(
  process.env.PDF_SANDBOX_MAX_CONCURRENCY,
  1,
  "PDF_SANDBOX_MAX_CONCURRENCY",
);
const server = createPdfSandboxServer({
  ...(authToken ? { authToken } : {}),
  maxConcurrency,
  onError: (error) => {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "pdf_sandbox_validation_failed",
      })}\n`,
    );
  },
  requestTimeoutMs: positiveInteger(
    process.env.PDF_SANDBOX_REQUEST_TIMEOUT_MS,
    45_000,
    "PDF_SANDBOX_REQUEST_TIMEOUT_MS",
  ),
  validator: new PdfSandboxValidator({
    maxHeapMb: positiveInteger(
      process.env.PDF_MAX_HEAP_MB,
      256,
      "PDF_MAX_HEAP_MB",
    ),
    maxImagePixels: positiveInteger(
      process.env.PDF_MAX_IMAGE_PIXELS,
      100_000_000,
      "PDF_MAX_IMAGE_PIXELS",
    ),
    maxOperators: positiveInteger(
      process.env.PDF_MAX_OPERATORS,
      1_000_000,
      "PDF_MAX_OPERATORS",
    ),
    maxPageDimension: positiveInteger(
      process.env.PDF_MAX_PAGE_DIMENSION,
      20_000,
      "PDF_MAX_PAGE_DIMENSION",
    ),
    maxPages: positiveInteger(
      process.env.PDF_MAX_PAGES,
      500,
      "PDF_MAX_PAGES",
    ),
    maxStreamBytes: positiveInteger(
      process.env.PDF_MAX_STREAM_BYTES,
      100 * 1024 * 1024,
      "PDF_MAX_STREAM_BYTES",
    ),
    timeoutMs: positiveInteger(
      process.env.PDF_SANDBOX_TIMEOUT_MS,
      30_000,
      "PDF_SANDBOX_TIMEOUT_MS",
    ),
  }),
});
let shuttingDown = false;

server.on("clientError", (_error, socket) => {
  if (socket.writable) {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  }
});

server.on("error", (error) => {
  process.stderr.write(
    `${JSON.stringify({
      error: error.message,
      event: "pdf_sandbox_server_error",
    })}\n`,
  );

  if (!shuttingDown) {
    process.exitCode = 1;
  }
});

server.listen(port, host, () => {
  process.stdout.write(
    `${JSON.stringify({
      authEnabled: Boolean(authToken),
      event: "pdf_sandbox_ready",
      host,
      maxConcurrency,
      port,
    })}\n`,
  );
});

const shutdown = (signal: string): void => {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  process.stdout.write(
    `${JSON.stringify({
      event: "pdf_sandbox_stopping",
      signal,
    })}\n`,
  );
  server.close((error) => {
    if (error) {
      process.stderr.write(
        `${JSON.stringify({
          error: error.message,
          event: "pdf_sandbox_shutdown_failed",
        })}\n`,
      );
      process.exitCode = 1;
    }
  });
  server.closeIdleConnections();

  const forceClose = setTimeout(() => {
    server.closeAllConnections();
  }, 10_000);
  forceClose.unref();
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

function positiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name}는 1 이상의 정수여야 합니다.`);
  }

  return parsed;
}

function integerInRange(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  const parsed = positiveInteger(value, fallback, name);

  if (parsed < minimum || parsed > maximum) {
    throw new Error(
      `${name}는 ${minimum} 이상 ${maximum} 이하여야 합니다.`,
    );
  }

  return parsed;
}
