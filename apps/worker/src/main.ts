import { handleMonitorWork } from "./handlers/monitor-work.js";
import { WorkerRuntime } from "./runtime.js";

const pollIntervalMs = Number.parseInt(
  process.env.WORKER_POLL_INTERVAL_MS ?? "1000",
  10,
);
const runtime = new WorkerRuntime();

runtime.register("monitor.work.requested", handleMonitorWork);

process.stdout.write(
  `${JSON.stringify({
    event: "worker_ready",
    handlers: ["monitor.work.requested"],
    pollIntervalMs,
  })}\n`,
);

const heartbeat = setInterval(() => {
  process.stdout.write(
    `${JSON.stringify({ event: "worker_heartbeat", timestamp: new Date().toISOString() })}\n`,
  );
}, Math.max(pollIntervalMs * 30, 30_000));

const shutdown = (signal: string): void => {
  clearInterval(heartbeat);
  process.stdout.write(`${JSON.stringify({ event: "worker_stopped", signal })}\n`);
  process.exit(0);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
