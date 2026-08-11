import { createBrowserSandboxGateway } from "./gateway.js";

const host = process.env.BROWSER_SANDBOX_GATEWAY_HOST ?? "127.0.0.1";
const port = positiveInteger(
  process.env.BROWSER_SANDBOX_GATEWAY_PORT,
  4300,
);
const server = createBrowserSandboxGateway({
  onError: (error) => console.error(error),
  requestTimeoutMs: positiveInteger(
    process.env.BROWSER_SANDBOX_GATEWAY_TIMEOUT_MS,
    45_000,
  ),
  upstreamHost:
    process.env.BROWSER_SANDBOX_UPSTREAM_HOST ?? "browser-sandbox",
  upstreamPort: positiveInteger(
    process.env.BROWSER_SANDBOX_UPSTREAM_PORT,
    4300,
  ),
});

await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, host, () => resolve());
});
process.stdout.write(
  `${JSON.stringify({ event: "browser_sandbox_gateway_ready", host, port })}\n`,
);

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
