import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  WorkspaceRetentionExpirationSchedulerService,
  WorkspaceRetentionExpirationService,
  type ClaimedWorkspaceRetentionExpiration,
  type WorkspaceRetentionExpirationObject,
} from "../src/index.js";

const claim: ClaimedWorkspaceRetentionExpiration = {
  claimOwner: "retention-worker:claim-1",
  requestId: "request-1",
  retainedUntil: "2026-08-10T00:00:00.000Z",
  workId: "work-1",
  workspaceId: "workspace-1",
};

describe("WorkspaceRetentionExpirationService", () => {
  it("deletes every retained object before completing the retained work", async () => {
    const calls: string[] = [];
    const objects: WorkspaceRetentionExpirationObject[] = [
      {
        attempts: 0,
        objectKey: "vault/source",
        status: "pending",
        storeKind: "vault_source",
        updatedAt: "2026-08-10T00:00:00.000Z",
      },
      {
        attempts: 1,
        objectKey: "signature/certificate",
        status: "deleted",
        storeKind: "license_signature_artifact",
        updatedAt: "2026-08-10T00:00:00.000Z",
      },
    ];
    const service = new WorkspaceRetentionExpirationService(
      {
        async claimDueRetentionExpirations() { return []; },
        async listRetentionExpirationObjects() { return objects; },
        async markRetentionExpirationObjectDeleted(_claim, object) {
          calls.push(`marked:${object.objectKey}`);
        },
        async markRetentionExpirationObjectFailed() {
          throw new Error("unexpected failure");
        },
        async completeRetentionExpiration(_claim, _at, event) {
          calls.push(`completed:${event.type}`);
        },
        async failRetentionExpiration() {
          throw new Error("unexpected expiration failure");
        },
      },
      {
        vault_source: {
          async deleteObject(objectKey) { calls.push(`deleted:${objectKey}`); },
        },
      },
      {
        clock: { now: () => new Date("2026-08-11T00:00:00.000Z") },
        ids: { next: () => "event-1" },
      },
    );

    await expect(service.executeSystem(claim)).resolves.toBeUndefined();
    expect(calls).toEqual([
      "deleted:vault/source",
      "marked:vault/source",
      "completed:workspace.retention.expiration.completed",
    ]);
  });

  it("records object and expiration failures when WORM deletion is still locked", async () => {
    const calls: string[] = [];
    const service = new WorkspaceRetentionExpirationService(
      {
        async claimDueRetentionExpirations() { return []; },
        async listRetentionExpirationObjects() {
          return [{
            attempts: 0,
            objectKey: "signature/locked",
            status: "pending" as const,
            storeKind: "license_signature_artifact" as const,
            updatedAt: "2026-08-10T00:00:00.000Z",
          }];
        },
        async markRetentionExpirationObjectDeleted() {
          throw new Error("unexpected success");
        },
        async markRetentionExpirationObjectFailed(_claim, object, error) {
          calls.push(`object:${object.objectKey}:${error}`);
        },
        async completeRetentionExpiration() {
          throw new Error("unexpected completion");
        },
        async failRetentionExpiration(_claim, error) {
          calls.push(`expiration:${error}`);
        },
      },
      {
        license_signature_artifact: {
          async deleteObject() { throw new Error("ObjectLock retention active"); },
        },
      },
      {
        clock: { now: () => new Date("2026-08-11T00:00:00.000Z") },
        ids: { next: () => "event-1" },
      },
    );

    await expect(service.executeSystem(claim)).rejects.toBeInstanceOf(
      DomainConflictError,
    );
    expect(calls).toEqual([
      "object:signature/locked:ObjectLock retention active",
      "expiration:ObjectLock retention active",
    ]);
  });
});

describe("WorkspaceRetentionExpirationSchedulerService", () => {
  it("claims due retention items with an explicit policy snapshot", async () => {
    const inputs: unknown[] = [];
    const scheduler = new WorkspaceRetentionExpirationSchedulerService(
      {
        async claimDueRetentionExpirations(input) {
          inputs.push(input);
          return [claim];
        },
      },
      { async executeSystem() {} },
      {
        activeLicenseRetentionDays: 2_555,
        evidencePackageRetentionDays: 3_650,
        licenseDocumentRetentionDays: 2_555,
        version: "approved-retention-v1",
      },
      {
        clock: { now: () => new Date("2026-08-11T00:00:00.000Z") },
        ids: { next: () => "claim-1" },
      },
      {
        batchSize: 5,
        failureRetryDelayMs: 60_000,
        leaseMs: 120_000,
        workerId: "retention-worker",
      },
    );

    await expect(scheduler.tick()).resolves.toEqual({
      claimed: 1,
      completed: 1,
      failed: 0,
    });
    expect(inputs).toEqual([{
      claimedUntil: "2026-08-11T00:02:00.000Z",
      failedBefore: "2026-08-10T23:59:00.000Z",
      limit: 5,
      now: "2026-08-11T00:00:00.000Z",
      policy: {
        activeLicenseRetentionDays: 2_555,
        evidencePackageRetentionDays: 3_650,
        licenseDocumentRetentionDays: 2_555,
        version: "approved-retention-v1",
      },
      workerId: "retention-worker:claim-1",
    }]);
  });
});
