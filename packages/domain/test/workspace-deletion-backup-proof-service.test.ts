import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  WorkspaceDeletionBackupProofSchedulerService,
  WorkspaceDeletionBackupProofService,
  type RecordWorkspaceDeletionBackupCheckInput,
} from "../src/index.js";

describe("WorkspaceDeletionBackupProofService", () => {
  it("records blocking evidence and verifies only after old recovery points disappear", async () => {
    const records: Array<{
      eventType?: string;
      input: RecordWorkspaceDeletionBackupCheckInput;
    }> = [];
    let blocked = true;
    const dependencies = {
      clock: { now: () => new Date("2026-08-11T02:00:00.000Z") },
      ids: { next: () => "event-1" },
    };
    const service = new WorkspaceDeletionBackupProofService(
      {
        async claimDueBackupProofs() { return []; },
        async recordBackupCheck(input, event) {
          records.push({ input, ...(event ? { eventType: event.type } : {}) });
        },
      },
      {
        providerId: "backup-test-v1",
        async verify() {
          return {
            blockingRecoveryPointCount: blocked ? 1 : 0,
            blockingRecoveryPointReferenceHashes: blocked ? [hash("point-1")] : [],
            checkedAt: blocked
              ? "2026-08-11T01:00:00.000Z"
              : "2026-08-11T02:00:00.000Z",
            ...(blocked
              ? { latestBlockingRecoveryPointCreatedAt: "2026-08-10T00:00:00.000Z" }
              : {}),
            providerId: "backup-test-v1",
            scopeReferenceHashes: [hash("scope-1")],
          };
        },
      },
      dependencies,
    );

    await expect(service.verifySystem(
      "workspace-1",
      "request-1",
      "2026-08-11T00:00:00.000Z",
      "worker-1",
    )).resolves.toBe("pending");
    blocked = false;
    await expect(service.verifySystem(
      "workspace-1",
      "request-1",
      "2026-08-11T00:00:00.000Z",
      "worker-1",
    )).resolves.toBe("verified");

    expect(records[0]?.input).toMatchObject({
      blockingRecoveryPointCount: 1,
      claimOwner: "worker-1",
      status: "pending",
    });
    expect(records[0]?.input.evidenceSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(records[0]?.eventType).toBeUndefined();
    expect(records[1]).toMatchObject({
      eventType: "workspace.deletion.backup.verified",
      input: { blockingRecoveryPointCount: 0, status: "verified" },
    });
  });

  it("records verifier errors without manufacturing evidence", async () => {
    const records: RecordWorkspaceDeletionBackupCheckInput[] = [];
    const service = new WorkspaceDeletionBackupProofService(
      {
        async claimDueBackupProofs() { return []; },
        async recordBackupCheck(input) { records.push(input); },
      },
      {
        providerId: "backup-test-v1",
        async verify() { throw new Error("backup unavailable"); },
      },
      {
        clock: { now: () => new Date("2026-08-11T02:00:00.000Z") },
        ids: { next: () => "unused" },
      },
    );

    await expect(service.verifySystem(
      "workspace-1",
      "request-1",
      "2026-08-11T00:00:00.000Z",
      "worker-1",
    )).rejects.toThrow("backup unavailable");
    expect(records).toEqual([expect.objectContaining({
      checkedAt: "2026-08-11T02:00:00.000Z",
      lastError: "backup unavailable",
      status: "failed",
    })]);
    expect(records[0]).not.toHaveProperty("evidenceSha256");
  });
});

describe("WorkspaceDeletionBackupProofSchedulerService", () => {
  it("claims due proofs with a lease and isolates pending, verified, and failed results", async () => {
    const claims: unknown[] = [];
    const scheduler = new WorkspaceDeletionBackupProofSchedulerService(
      {
        async claimDueBackupProofs(input) {
          claims.push(input);
          return ["pending", "verified", "failed"].map((requestId) => ({
            boundaryAt: "2026-08-01T00:00:00.000Z",
            claimOwner: "backup-worker:generated",
            requestId,
            workspaceId: "workspace-1",
          }));
        },
      },
      {
        async verifySystem(_workspaceId, requestId) {
          if (requestId === "failed") throw new Error("failed");
          return requestId as "pending" | "verified";
        },
      },
      {
        clock: { now: () => new Date("2026-08-11T00:00:00.000Z") },
        ids: { next: () => "generated" },
      },
      {
        batchSize: 3,
        leaseMs: 120_000,
        retryDelayMs: 60_000,
        workerId: "backup-worker",
      },
    );

    await expect(scheduler.tick()).resolves.toEqual({
      claimed: 3,
      failed: 1,
      pending: 1,
      verified: 1,
    });
    expect(claims).toEqual([{
      claimedUntil: "2026-08-11T00:02:00.000Z",
      limit: 3,
      now: "2026-08-11T00:00:00.000Z",
      retryBefore: "2026-08-10T23:59:00.000Z",
      workerId: "backup-worker:generated",
    }]);
  });
});

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
