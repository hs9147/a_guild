import type {
  JobEnvelope,
  MonitorWorkPayload,
} from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

import { createMonitorWorkHandler } from "../src/handlers/monitor-work.js";

const job: JobEnvelope<MonitorWorkPayload> = {
  id: "job-1",
  occurredAt: "2026-07-29T00:00:00.000Z",
  payload: {
    idempotencyKey: "schedule-window-1",
    trigger: "scheduled",
    workId: "work-1",
  },
  traceId: "trace-1",
  type: "monitor.work.requested",
  version: 1,
  workspaceId: "workspace-1",
};

describe("createMonitorWorkHandler", () => {
  it("runs provider monitoring and emits bounded result metadata", async () => {
    const execute = vi.fn(async () => ({
      executionStatus: "executed" as const,
      monitoring: {
        derivativeFileId: "file-1",
        matchesReceived: 4,
        provider: "google-cloud-vision-web-v1",
        recorded: 3,
        status: "completed" as const,
      },
      run: completedRun(),
    }));
    const log = vi.fn();
    const handler = createMonitorWorkHandler(
      { execute },
      { log },
    );

    await handler(job);

    expect(execute).toHaveBeenCalledWith({
      idempotencyKey: "schedule-window-1",
      trigger: "scheduled",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    expect(log).toHaveBeenCalledWith({
      derivativeFileId: "file-1",
      event: "monitor_work_completed",
      executionStatus: "executed",
      jobId: "job-1",
      matchesReceived: 4,
      provider: "google-cloud-vision-web-v1",
      recorded: 3,
      runId: "run-1",
      runStatus: "completed",
      status: "completed",
      traceId: "trace-1",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
  });
});

function completedRun() {
  return {
    attemptCount: 1,
    derivativeFileId: "file-1",
    finishedAt: "2026-07-29T00:00:01.000Z",
    id: "run-1",
    idempotencyKey: "schedule-window-1",
    matchesReceived: 4,
    provider: "google-cloud-vision-web-v1",
    recorded: 3,
    startedAt: "2026-07-29T00:00:00.000Z",
    status: "completed" as const,
    trigger: "scheduled" as const,
    updatedAt: "2026-07-29T00:00:01.000Z",
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}
