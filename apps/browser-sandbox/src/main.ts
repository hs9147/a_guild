import { chromium } from "playwright-core";

import { PlaywrightScreenshotRenderer } from "./playwright-renderer.js";
import { createBrowserSandboxServer } from "./server.js";

const host = process.env.BROWSER_SANDBOX_HOST ?? "127.0.0.1";
const port = positiveInteger(process.env.BROWSER_SANDBOX_PORT, 4300);
const authToken = process.env.BROWSER_SANDBOX_AUTH_TOKEN?.trim();

if (process.env.NODE_ENV === "production" && !authToken) {
  throw new Error(
    "운영 Browser sandbox에는 BROWSER_SANDBOX_AUTH_TOKEN이 필요합니다.",
  );
}

const browser = await chromium.launch({
  chromiumSandbox: true,
  ...(process.env.BROWSER_SANDBOX_EXECUTABLE_PATH?.trim()
    ? {
        executablePath:
          process.env.BROWSER_SANDBOX_EXECUTABLE_PATH.trim(),
      }
    : {}),
  headless: true,
});
const maxInputBytes = positiveInteger(
  process.env.BROWSER_SANDBOX_MAX_INPUT_BYTES,
  2 * 1024 * 1024,
);
const server = createBrowserSandboxServer({
  ...(authToken ? { authToken } : {}),
  maxConcurrency: positiveInteger(
    process.env.BROWSER_SANDBOX_MAX_CONCURRENCY,
    1,
  ),
  maxInputBytes,
  onError: (error) => console.error(error),
  renderer: new PlaywrightScreenshotRenderer(browser, {
    maxInputBytes,
    maxOutputBytes: positiveInteger(
      process.env.BROWSER_SANDBOX_MAX_OUTPUT_BYTES,
      16 * 1024 * 1024,
    ),
    maxPageHeight: positiveInteger(
      process.env.BROWSER_SANDBOX_MAX_PAGE_HEIGHT,
      10_000,
    ),
    ...(process.env.BROWSER_SANDBOX_RENDERER_ID
      ? { rendererId: process.env.BROWSER_SANDBOX_RENDERER_ID }
      : {}),
    timeoutMs: positiveInteger(
      process.env.BROWSER_SANDBOX_RENDER_TIMEOUT_MS,
      20_000,
    ),
    viewportHeight: positiveInteger(
      process.env.BROWSER_SANDBOX_VIEWPORT_HEIGHT,
      900,
    ),
    viewportWidth: positiveInteger(
      process.env.BROWSER_SANDBOX_VIEWPORT_WIDTH,
      1_440,
    ),
  }),
  requestTimeoutMs: positiveInteger(
    process.env.BROWSER_SANDBOX_REQUEST_TIMEOUT_MS,
    30_000,
  ),
});

await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, host, () => resolve());
});
process.stdout.write(
  `${JSON.stringify({ event: "browser_sandbox_ready", host, port })}\n`,
);

let shuttingDown = false;
const shutdown = async (): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await browser.close();
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
