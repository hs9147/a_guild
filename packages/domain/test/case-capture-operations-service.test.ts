import {
  CaseCaptureOperationsService,
  type CaseCaptureCleanupRunInput,
  type CaseCaptureMaintenanceObjectStore,
  type CaseCaptureRepository,
} from "../src/index.js";
import { describe, expect, it, vi } from "vitest";

const DIGEST = "a".repeat(64);

describe("CaseCaptureOperationsService", () => {
  it("reports permission-scoped processing delay and recent outcomes", async () => {
    const requirePermission = vi.fn(async () => undefined);
    const repository = {
      latestCleanupRun: vi.fn(async () => null),
      metrics: vi.fn(async () => ({
        capturedRecent: 7,
        failedRecent: 1,
        oldestRequestedAt: "2026-08-20T00:50:00.000Z",
        requested: 2,
      })),
    } as unknown as CaseCaptureRepository;
    const service = new CaseCaptureOperationsService(
      repository,
      undefined,
      { requirePermission },
      {
        clock: { now: () => new Date("2026-08-20T01:00:00.000Z") },
        ids: { next: () => "unused" },
      },
    );

    await expect(service.status({
      subject: "capture-auditor",
      workspaceId: "workspace-1",
    })).resolves.toEqual({
      alerts: {
        criticalDelayMs: 900_000,
        reasons: [
          "case_capture_processing_delayed",
          "case_capture_recent_failures",
        ],
        status: "warning",
        warningDelayMs: 300_000,
      },
      cleanup: { latest: null },
      counts: { capturedRecent: 7, failedRecent: 1, requested: 2 },
      delays: { oldestRequestedMs: 600_000 },
      measuredAt: "2026-08-20T01:00:00.000Z",
      oldestRequestedAt: "2026-08-20T00:50:00.000Z",
      recentWindowMs: 86_400_000,
    });
    expect(requirePermission).toHaveBeenCalledWith(
      "workspace-1",
      "capture-auditor",
      "manage_audit",
    );
    expect(repository.metrics).toHaveBeenCalledWith(
      "workspace-1",
      "2026-08-19T01:00:00.000Z",
    );
  });

  it("raises a critical alert while the latest orphan cleanup is failed", async () => {
    const failedCleanup = {
      completedAt: "2026-08-20T00:55:00.000Z",
      cutoffAt: "2026-08-19T00:55:00.000Z",
      deletedCount: 0,
      errorCode: "case_capture_orphan_cleanup_failed",
      errorMessage: "safe failure",
      id: "cleanup-failed",
      referencedCount: 0,
      scannedCount: 1,
      skippedCount: 1,
      startedAt: "2026-08-20T00:54:00.000Z",
      status: "failed" as const,
    };
    const repository = {
      latestCleanupRun: vi.fn()
        .mockResolvedValueOnce(failedCleanup)
        .mockResolvedValueOnce({
          ...failedCleanup,
          completedAt: "2026-08-20T00:59:00.000Z",
          errorCode: undefined,
          errorMessage: undefined,
          id: "cleanup-completed",
          status: "completed" as const,
        }),
      metrics: vi.fn(async () => ({
        capturedRecent: 0,
        failedRecent: 0,
        requested: 0,
      })),
    } as unknown as CaseCaptureRepository;
    const service = new CaseCaptureOperationsService(
      repository,
      undefined,
      { requirePermission: async () => undefined },
      {
        clock: { now: () => new Date("2026-08-20T01:00:00.000Z") },
        ids: { next: () => "unused" },
      },
    );

    await expect(service.status({
      subject: "capture-auditor",
      workspaceId: "workspace-1",
    })).resolves.toMatchObject({
      alerts: {
        reasons: ["case_capture_cleanup_failed"],
        status: "critical",
      },
      cleanup: {
        latest: {
          completedAt: "2026-08-20T00:55:00.000Z",
          errorCode: "case_capture_orphan_cleanup_failed",
          startedAt: "2026-08-20T00:54:00.000Z",
          status: "failed",
        },
      },
    });
    await expect(service.status({
      subject: "capture-auditor",
      workspaceId: "workspace-1",
    })).resolves.toMatchObject({
      alerts: { reasons: [], status: "ok" },
      cleanup: { latest: { status: "completed" } },
    });
  });

  it("deletes only old unreferenced canonical objects and records continuation", async () => {
    const referencedKey = `case-captures/workspace-1/case-1/capture-1/snapshot-${DIGEST}.snapshot`;
    const orphanKey = `case-captures/workspace-1/case-1/capture-2/dom-${DIGEST}.html`;
    const recentKey = `case-captures/workspace-1/case-1/capture-3/pdf-${DIGEST}.pdf`;
    const malformedKey = `case-captures/workspace-1/../../unsafe-${DIGEST}.snapshot`;
    const runs: CaseCaptureCleanupRunInput[] = [];
    const repository = {
      isObjectReferenced: vi.fn(async (_workspaceId: string, objectKey: string) =>
        objectKey === referencedKey,
      ),
      latestCleanupCursor: vi.fn(async () => "opaque-page-1"),
      recordCleanupRun: vi.fn(async (run: CaseCaptureCleanupRunInput) => {
        runs.push(run);
      }),
    } as unknown as CaseCaptureRepository;
    const deleteObject = vi.fn(async () => undefined);
    const objects = {
      deleteObject,
      listCandidates: vi.fn(async () => ({
        items: [
          { lastModifiedAt: "2026-08-18T00:00:00.000Z", objectKey: referencedKey, sizeBytes: 1 },
          { lastModifiedAt: "2026-08-18T00:00:00.000Z", objectKey: orphanKey, sizeBytes: 2 },
          { lastModifiedAt: "2026-08-19T12:00:00.000Z", objectKey: recentKey, sizeBytes: 3 },
          { lastModifiedAt: "2026-08-18T00:00:00.000Z", objectKey: malformedKey, sizeBytes: 4 },
        ],
        nextCursor: "opaque-page-2",
      })),
      store: vi.fn(),
    } satisfies CaseCaptureMaintenanceObjectStore;
    const service = new CaseCaptureOperationsService(
      repository,
      objects,
      undefined,
      {
        clock: { now: () => new Date("2026-08-20T00:00:00.000Z") },
        ids: { next: () => "cleanup-run-1" },
      },
    );

    const result = await service.runOrphanCleanup();

    expect(objects.listCandidates).toHaveBeenCalledWith({
      cursor: "opaque-page-1",
      limit: 1_000,
    });
    expect(repository.isObjectReferenced).toHaveBeenCalledTimes(2);
    expect(deleteObject).toHaveBeenCalledOnce();
    expect(deleteObject).toHaveBeenCalledWith(orphanKey);
    expect(result).toMatchObject({
      cutoffAt: "2026-08-19T00:00:00.000Z",
      deletedCount: 1,
      nextCursor: "opaque-page-2",
      referencedCount: 1,
      scanCursor: "opaque-page-1",
      scannedCount: 4,
      skippedCount: 2,
      status: "completed",
    });
    expect(runs).toEqual([result]);
  });

  it("records a resumable sanitized failure when object deletion stops a page", async () => {
    const objectKey = `case-captures/workspace-1/case-1/capture-1/snapshot-${DIGEST}.snapshot`;
    const runs: CaseCaptureCleanupRunInput[] = [];
    const repository = {
      isObjectReferenced: vi.fn(async () => false),
      latestCleanupCursor: vi.fn(async () => "retry-this-page"),
      recordCleanupRun: vi.fn(async (run: CaseCaptureCleanupRunInput) => {
        runs.push(run);
      }),
    } as unknown as CaseCaptureRepository;
    const service = new CaseCaptureOperationsService(
      repository,
      {
        deleteObject: vi.fn(async () => {
          throw new Error("secret-token-must-not-be-recorded");
        }),
        listCandidates: vi.fn(async () => ({
          items: [{
            lastModifiedAt: "2026-08-18T00:00:00.000Z",
            objectKey,
            sizeBytes: 1,
          }],
          nextCursor: "do-not-advance-after-failure",
        })),
        store: vi.fn(),
      },
      undefined,
      {
        clock: { now: () => new Date("2026-08-20T00:00:00.000Z") },
        ids: { next: () => "cleanup-run-failed" },
      },
    );

    await expect(service.runOrphanCleanup()).rejects.toThrow(
      "secret-token-must-not-be-recorded",
    );
    expect(runs).toEqual([
      expect.objectContaining({
        errorCode: "case_capture_orphan_cleanup_failed",
        errorMessage: "캡처 고아 객체 정리 실행에 실패했습니다. (Error)",
        scanCursor: "retry-this-page",
        scannedCount: 1,
        skippedCount: 1,
        status: "failed",
      }),
    ]);
    expect(JSON.stringify(runs)).not.toContain("secret-token");
  });
});
