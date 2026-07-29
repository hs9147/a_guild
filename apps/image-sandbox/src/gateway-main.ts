import { createImageSandboxGateway } from "./gateway.js";

const host =
  process.env.IMAGE_SANDBOX_GATEWAY_HOST ?? "127.0.0.1";
const port = integerInRange(
  process.env.IMAGE_SANDBOX_GATEWAY_PORT,
  4_200,
  1,
  65_535,
  "IMAGE_SANDBOX_GATEWAY_PORT",
);
const upstreamHost =
  process.env.IMAGE_SANDBOX_UPSTREAM_HOST ?? "image-sandbox";
const upstreamPort = integerInRange(
  process.env.IMAGE_SANDBOX_UPSTREAM_PORT,
  4_200,
  1,
  65_535,
  "IMAGE_SANDBOX_UPSTREAM_PORT",
);
const server = createImageSandboxGateway({
  onError: (error) => {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "image_sandbox_gateway_upstream_failed",
      })}\n`,
    );
  },
  requestTimeoutMs: positiveInteger(
    process.env.IMAGE_SANDBOX_GATEWAY_TIMEOUT_MS,
    60_000,
    "IMAGE_SANDBOX_GATEWAY_TIMEOUT_MS",
  ),
  upstreamHost,
  upstreamPort,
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
      event: "image_sandbox_gateway_error",
    })}\n`,
  );

  if (!shuttingDown) {
    process.exitCode = 1;
  }
});

server.listen(port, host, () => {
  process.stdout.write(
    `${JSON.stringify({
      event: "image_sandbox_gateway_ready",
      host,
      port,
      upstreamHost,
      upstreamPort,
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
      event: "image_sandbox_gateway_stopping",
      signal,
    })}\n`,
  );
  server.close((error) => {
    if (error) {
      process.stderr.write(
        `${JSON.stringify({
          error: error.message,
          event: "image_sandbox_gateway_shutdown_failed",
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
