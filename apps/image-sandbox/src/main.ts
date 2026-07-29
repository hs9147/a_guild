import {
  PdfDerivativeTransformer,
  PsdDerivativeTransformer,
  SharpDerivativeTransformer,
} from "@artist-guild/infrastructure";

import { createImageSandboxServer } from "./server.js";

const host = process.env.IMAGE_SANDBOX_HOST ?? "127.0.0.1";
const port = integerInRange(
  process.env.IMAGE_SANDBOX_PORT,
  4_200,
  1,
  65_535,
  "IMAGE_SANDBOX_PORT",
);
const authToken = process.env.IMAGE_SANDBOX_AUTH_TOKEN?.trim();

if (process.env.NODE_ENV === "production" && !authToken) {
  throw new Error(
    "운영 Image sandbox에는 IMAGE_SANDBOX_AUTH_TOKEN이 필요합니다.",
  );
}

const maxConcurrency = positiveInteger(
  process.env.IMAGE_SANDBOX_MAX_CONCURRENCY,
  1,
  "IMAGE_SANDBOX_MAX_CONCURRENCY",
);
const server = createImageSandboxServer({
  ...(authToken ? { authToken } : {}),
  maxConcurrency,
  onError: (error) => {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "image_sandbox_derivation_failed",
      })}\n`,
    );
  },
  requestTimeoutMs: positiveInteger(
    process.env.IMAGE_SANDBOX_REQUEST_TIMEOUT_MS,
    45_000,
    "IMAGE_SANDBOX_REQUEST_TIMEOUT_MS",
  ),
  transformers: [
    new SharpDerivativeTransformer({
      maxDimension: positiveInteger(
        process.env.DERIVATIVE_MAX_DIMENSION,
        2_048,
        "DERIVATIVE_MAX_DIMENSION",
      ),
      maxInputBytes: positiveInteger(
        process.env.DERIVATIVE_MAX_INPUT_BYTES,
        100 * 1024 * 1024,
        "DERIVATIVE_MAX_INPUT_BYTES",
      ),
      maxInputChannels: positiveInteger(
        process.env.DERIVATIVE_MAX_INPUT_CHANNELS,
        5,
        "DERIVATIVE_MAX_INPUT_CHANNELS",
      ),
      maxInputPixels: positiveInteger(
        process.env.DERIVATIVE_MAX_INPUT_PIXELS,
        100_000_000,
        "DERIVATIVE_MAX_INPUT_PIXELS",
      ),
      maxOutputBytes: positiveInteger(
        process.env.DERIVATIVE_MAX_OUTPUT_BYTES,
        16 * 1024 * 1024,
        "DERIVATIVE_MAX_OUTPUT_BYTES",
      ),
      timeoutMs: positiveInteger(
        process.env.DERIVATIVE_TIMEOUT_MS,
        30_000,
        "DERIVATIVE_TIMEOUT_MS",
      ),
    }),
    new PdfDerivativeTransformer({
      maxDimension: positiveInteger(
        process.env.DERIVATIVE_MAX_DIMENSION,
        2_048,
        "DERIVATIVE_MAX_DIMENSION",
      ),
      maxEmbeddedImagePixels: positiveInteger(
        process.env.PDF_MAX_IMAGE_PIXELS,
        100_000_000,
        "PDF_MAX_IMAGE_PIXELS",
      ),
      maxInputBytes: positiveInteger(
        process.env.DERIVATIVE_MAX_INPUT_BYTES,
        100 * 1024 * 1024,
        "DERIVATIVE_MAX_INPUT_BYTES",
      ),
      maxOutputBytes: positiveInteger(
        process.env.DERIVATIVE_MAX_OUTPUT_BYTES,
        16 * 1024 * 1024,
        "DERIVATIVE_MAX_OUTPUT_BYTES",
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
      maxRenderPixels: positiveInteger(
        process.env.PDF_DERIVATIVE_MAX_RENDER_PIXELS,
        16_777_216,
        "PDF_DERIVATIVE_MAX_RENDER_PIXELS",
      ),
      renderScale: positiveNumber(
        process.env.PDF_DERIVATIVE_RENDER_SCALE,
        2,
        "PDF_DERIVATIVE_RENDER_SCALE",
      ),
      timeoutMs: positiveInteger(
        process.env.DERIVATIVE_TIMEOUT_MS,
        30_000,
        "DERIVATIVE_TIMEOUT_MS",
      ),
    }),
    new PsdDerivativeTransformer({
      maxDecodedBytes: positiveInteger(
        process.env.PSD_DERIVATIVE_MAX_DECODED_BYTES,
        128 * 1024 * 1024,
        "PSD_DERIVATIVE_MAX_DECODED_BYTES",
      ),
      maxDimension: positiveInteger(
        process.env.DERIVATIVE_MAX_DIMENSION,
        2_048,
        "DERIVATIVE_MAX_DIMENSION",
      ),
      maxInputBytes: positiveInteger(
        process.env.DERIVATIVE_MAX_INPUT_BYTES,
        100 * 1024 * 1024,
        "DERIVATIVE_MAX_INPUT_BYTES",
      ),
      maxOutputBytes: positiveInteger(
        process.env.DERIVATIVE_MAX_OUTPUT_BYTES,
        16 * 1024 * 1024,
        "DERIVATIVE_MAX_OUTPUT_BYTES",
      ),
      maxSourcePixels: positiveInteger(
        process.env.PSD_DERIVATIVE_MAX_SOURCE_PIXELS,
        25_000_000,
        "PSD_DERIVATIVE_MAX_SOURCE_PIXELS",
      ),
      timeoutMs: positiveInteger(
        process.env.DERIVATIVE_TIMEOUT_MS,
        30_000,
        "DERIVATIVE_TIMEOUT_MS",
      ),
    }),
  ],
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
      event: "image_sandbox_server_error",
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
      event: "image_sandbox_ready",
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
      event: "image_sandbox_stopping",
      signal,
    })}\n`,
  );
  server.close((error) => {
    if (error) {
      process.stderr.write(
        `${JSON.stringify({
          error: error.message,
          event: "image_sandbox_shutdown_failed",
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

function positiveNumber(
  value: string | undefined,
  fallback: number,
  name: string,
): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name}은 0보다 커야 합니다.`);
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
