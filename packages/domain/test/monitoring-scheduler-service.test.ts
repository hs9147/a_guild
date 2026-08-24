import { describe, expect, it, vi } from "vitest";

import { MonitoringSchedulerService } from "../src/index.js";

describe("MonitoringSchedulerService", () => {
  it("publishes deterministic scheduled jobs for due works", async () => {
    const findDue = vi.fn(async () => [
      {
        monitoringIntervalMinutes: 60,
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      {
        monitoringIntervalMinutes: 120,
        workId: "work-2",
        workspaceId: "workspace-2",
      },
    ]);
    const publish = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("queue unavailable"));
    let sequence = 0;
    const service = new MonitoringSchedulerService(
      { findDue },
      { publish },
      "provider-1",
      {
        clock: {
          now: () => new Date("2026-07-29T00:00:00.000Z"),
        },
        ids: {
          next: () => `job-${++sequence}`,
        },
      },
      {
        batchSize: 25,
        failureRetryDelayMs: 60_000,
        intervalMs: 24 * 60 * 60_000,
        runningLeaseMs: 300_000,
      },
    );

    await expect(service.tick()).resolves.toEqual({
      candidates: 2,
      failed: 1,
      published: 1,
      timestamp: "2026-07-29T00:00:00.000Z",
    });
    expect(findDue).toHaveBeenCalledWith({
      dueBefore: "2026-07-28T00:00:00.000Z",
      limit: 25,
      now: "2026-07-29T00:00:00.000Z",
      provider: "provider-1",
      reclaimBefore: "2026-07-28T23:55:00.000Z",
      retryBefore: "2026-07-28T23:59:00.000Z",
    });
    expect(publish).toHaveBeenNthCalledWith(1, {
      id: "job-1",
      occurredAt: "2026-07-29T00:00:00.000Z",
      payload: {
        idempotencyKey: `scheduled:${Math.floor(
          new Date("2026-07-29T00:00:00.000Z").getTime() / 3_600_000,
        )}`,
        trigger: "scheduled",
        workId: "work-1",
      },
      traceId: "job-1",
      type: "monitor.work.requested",
      version: 1,
      workspaceId: "workspace-1",
    });
  });
});
