import { randomUUID } from "node:crypto";

import type {
  JobEnvelope,
  MonitorWorkPayload,
} from "@artist-guild/contracts";
import { InMemoryJobQueue } from "@artist-guild/infrastructure";

const intervalMs = Number.parseInt(
  process.env.SCHEDULER_INTERVAL_MS ?? "60000",
  10,
);
const workspaceId =
  process.env.DEFAULT_WORKSPACE_ID ??
  "00000000-0000-4000-8000-000000000001";
const queue = new InMemoryJobQueue();

const enqueueMonitoringTick = async (): Promise<void> => {
  const timestamp = new Date().toISOString();
  const job: JobEnvelope<MonitorWorkPayload> = {
    id: randomUUID(),
    occurredAt: timestamp,
    payload: {
      workId: "replace-with-active-work-query",
    },
    traceId: randomUUID(),
    type: "monitor.work.requested",
    version: 1,
    workspaceId,
  };

  await queue.publish(job);
  process.stdout.write(
    `${JSON.stringify({
      event: "scheduler_tick",
      queuedJobs: queue.drain().length,
      timestamp,
    })}\n`,
  );
};

await enqueueMonitoringTick();
const timer = setInterval(() => void enqueueMonitoringTick(), intervalMs);

const shutdown = (signal: string): void => {
  clearInterval(timer);
  process.stdout.write(
    `${JSON.stringify({ event: "scheduler_stopped", signal })}\n`,
  );
  process.exit(0);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
