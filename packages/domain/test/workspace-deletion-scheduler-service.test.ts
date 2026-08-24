import { describe, expect, it } from "vitest";

import { WorkspaceDeletionSchedulerService } from "../src/index.js";

describe("WorkspaceDeletionSchedulerService", () => {
  it("claims due requests and isolates execution failures", async () => {
    const claims: unknown[] = [];
    const executed: string[] = [];
    const scheduler = new WorkspaceDeletionSchedulerService(
      {
        async claimDue(input) {
          claims.push(input);
          return [
            { requestId: "request-1", workspaceId: "workspace-1" },
            { requestId: "request-2", workspaceId: "workspace-2" },
          ];
        },
      },
      {
        async executeSystem(workspaceId, requestId) {
          executed.push(`${workspaceId}/${requestId}`);
          if (requestId === "request-2") throw new Error("delete failed");
          return {} as never;
        },
      },
      {
        clock: { now: () => new Date("2026-08-11T00:00:00.000Z") },
        ids: { next: () => "worker-id" },
      },
      {
        batchSize: 5,
        failureRetryDelayMs: 60_000,
        leaseMs: 120_000,
      },
    );

    await expect(scheduler.tick()).resolves.toEqual({
      claimed: 2,
      completed: 1,
      failed: 1,
    });
    expect(claims).toEqual([
      {
        claimedUntil: "2026-08-11T00:02:00.000Z",
        failedBefore: "2026-08-10T23:59:00.000Z",
        limit: 5,
        now: "2026-08-11T00:00:00.000Z",
        workerId: "workspace-deletion-scheduler-worker-id",
      },
    ]);
    expect(executed).toEqual([
      "workspace-1/request-1",
      "workspace-2/request-2",
    ]);
  });
});
