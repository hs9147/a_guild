import { describe, expect, it } from "vitest";
import { EventOperationsService } from "../src/index.js";

describe("EventOperationsService", () => {
  it("reports warning/critical delay and requires audit permission", async () => {
    let permission = "";
    const service = new EventOperationsService({
      async metrics() { return { inbox: { completed: 2, failed: 1, maximumAttempts: 3, oldestUnfinishedAt: "2026-08-13T00:20:00.000Z", processing: 1 }, outbox: { failed: 0, maximumAttempts: 2, oldestPendingAt: "2026-08-13T00:00:00.000Z", pending: 1, publishedRetained: 4 } }; },
      async prune() { throw new Error("unexpected"); },
    }, { async requirePermission(_workspace, _subject, value) { permission = value; return {} as never; } }, {
      clock: { now: () => new Date("2026-08-13T00:31:00.000Z") }, ids: { next: () => "id" },
    });
    const status = await service.status({ subject: "owner", workspaceId: "workspace-1" });
    expect(permission).toBe("manage_audit");
    expect(status.alerts.status).toBe("critical");
    expect(status.delays).toEqual({ inboxOldestMs: 660_000, outboxOldestMs: 1_860_000 });
  });

  it("uses bounded retention cutoffs", async () => {
    let input: unknown;
    const service = new EventOperationsService({
      async metrics() { throw new Error("unexpected"); },
      async prune(value) { input = value; return { ...value, inboxDeleted: 0, outboxDeleted: 0 }; },
    }, undefined, { clock: { now: () => new Date("2026-08-13T00:00:00.000Z") }, ids: { next: () => "run-1" } }, { inboxRetentionMs: 2_000, maximumPruneBatch: 10, outboxRetentionMs: 4_000 });
    await service.runRetention();
    expect(input).toEqual({ completedAt: "2026-08-13T00:00:00.000Z", inboxBefore: "2026-08-12T23:59:58.000Z", limit: 10, outboxBefore: "2026-08-12T23:59:56.000Z", runId: "run-1" });
  });
});
