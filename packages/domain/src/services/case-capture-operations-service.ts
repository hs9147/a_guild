import type { WorkDependencies } from "../model/work.js";
import type {
  CaseCaptureCleanupRunInput,
  CaseCaptureRepository,
} from "../ports/case-capture-repository.js";
import type { CaseCaptureMaintenanceObjectStore } from "../ports/web-capture.js";
import type { WorkspaceService } from "./workspace-service.js";

export interface CaseCaptureOperationsServiceOptions {
  cleanupBatchSize?: number;
  cleanupGraceMs?: number;
  criticalDelayMs?: number;
  recentWindowMs?: number;
  warningDelayMs?: number;
}

export class CaseCaptureOperationsService {
  private readonly cleanupBatchSize: number;
  private readonly cleanupGraceMs: number;
  private readonly criticalDelayMs: number;
  private readonly recentWindowMs: number;
  private readonly warningDelayMs: number;

  constructor(
    private readonly repository: CaseCaptureRepository,
    private readonly objects: CaseCaptureMaintenanceObjectStore | undefined,
    private readonly workspaces: Pick<WorkspaceService, "requirePermission"> | undefined,
    private readonly dependencies: WorkDependencies,
    options: CaseCaptureOperationsServiceOptions = {},
  ) {
    this.cleanupBatchSize = options.cleanupBatchSize ?? 1_000;
    this.cleanupGraceMs = options.cleanupGraceMs ?? 86_400_000;
    this.warningDelayMs = options.warningDelayMs ?? 5 * 60_000;
    this.criticalDelayMs = options.criticalDelayMs ?? 15 * 60_000;
    this.recentWindowMs = options.recentWindowMs ?? 86_400_000;
    for (const value of [
      this.cleanupBatchSize,
      this.cleanupGraceMs,
      this.warningDelayMs,
      this.criticalDelayMs,
      this.recentWindowMs,
    ]) {
      if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error("캡처 운영 설정이 올바르지 않습니다.");
      }
    }
    if (this.cleanupBatchSize > 1_000) {
      throw new Error("캡처 고아 정리 배치는 1,000건을 초과할 수 없습니다.");
    }
    if (this.cleanupGraceMs < 60 * 60_000) {
      throw new Error("캡처 고아 정리 유예는 최소 1시간이어야 합니다.");
    }
    if (this.warningDelayMs >= this.criticalDelayMs) {
      throw new Error("캡처 지연 임계값 순서가 올바르지 않습니다.");
    }
  }

  async status(input: { subject: string; workspaceId: string }) {
    if (!this.workspaces) throw new Error("작업공간 권한 서비스가 필요합니다.");
    await this.workspaces.requirePermission(
      input.workspaceId,
      input.subject,
      "manage_audit",
    );
    const now = this.dependencies.clock.now();
    const measuredAt = now.toISOString();
    const [metrics, latestCleanup] = await Promise.all([
      this.repository.metrics(
        input.workspaceId,
        new Date(now.getTime() - this.recentWindowMs).toISOString(),
      ),
      this.repository.latestCleanupRun(),
    ]);
    const oldestRequestedMs = metrics.oldestRequestedAt
      ? Math.max(0, now.getTime() - Date.parse(metrics.oldestRequestedAt))
      : 0;
    const reasons: Array<
      | "case_capture_cleanup_failed"
      | "case_capture_processing_critical"
      | "case_capture_processing_delayed"
      | "case_capture_recent_failures"
    > = [];
    if (latestCleanup?.status === "failed") {
      reasons.push("case_capture_cleanup_failed");
    }
    if (oldestRequestedMs >= this.criticalDelayMs) {
      reasons.push("case_capture_processing_critical");
    } else if (oldestRequestedMs >= this.warningDelayMs) {
      reasons.push("case_capture_processing_delayed");
    }
    if (metrics.failedRecent > 0) {
      reasons.push("case_capture_recent_failures");
    }
    const status =
      latestCleanup?.status === "failed" ||
      oldestRequestedMs >= this.criticalDelayMs
        ? "critical"
        : reasons.length > 0
          ? "warning"
          : "ok";
    return {
      alerts: {
        criticalDelayMs: this.criticalDelayMs,
        reasons,
        status,
        warningDelayMs: this.warningDelayMs,
      },
      cleanup: {
        latest: latestCleanup
          ? {
              completedAt: latestCleanup.completedAt,
              ...(latestCleanup.errorCode
                ? { errorCode: latestCleanup.errorCode }
                : {}),
              startedAt: latestCleanup.startedAt,
              status: latestCleanup.status,
            }
          : null,
      },
      counts: {
        capturedRecent: metrics.capturedRecent,
        failedRecent: metrics.failedRecent,
        requested: metrics.requested,
      },
      delays: { oldestRequestedMs },
      measuredAt,
      ...(metrics.oldestRequestedAt
        ? { oldestRequestedAt: metrics.oldestRequestedAt }
        : {}),
      recentWindowMs: this.recentWindowMs,
    } as const;
  }

  async runOrphanCleanup() {
    if (!this.objects) throw new Error("캡처 객체 저장소가 필요합니다.");
    const startedAt = this.dependencies.clock.now().toISOString();
    const cutoffAt = new Date(
      Date.parse(startedAt) - this.cleanupGraceMs,
    ).toISOString();
    const scanCursor = await this.repository.latestCleanupCursor();
    const counts = {
      deletedCount: 0,
      referencedCount: 0,
      scannedCount: 0,
      skippedCount: 0,
    };
    let nextCursor: string | undefined;
    try {
      const page = await this.objects.listCandidates({
        ...(scanCursor ? { cursor: scanCursor } : {}),
        limit: this.cleanupBatchSize,
      });
      nextCursor = page.nextCursor;
      for (const candidate of page.items) {
        counts.scannedCount += 1;
        const location = parseCaseCaptureObjectKey(candidate.objectKey);
        const lastModifiedAt = Date.parse(candidate.lastModifiedAt);
        if (
          !location ||
          !Number.isFinite(lastModifiedAt) ||
          lastModifiedAt > Date.parse(cutoffAt)
        ) {
          counts.skippedCount += 1;
          continue;
        }
        if (
          await this.repository.isObjectReferenced(
            location.workspaceId,
            candidate.objectKey,
          )
        ) {
          counts.referencedCount += 1;
          continue;
        }
        await this.objects.deleteObject(candidate.objectKey);
        counts.deletedCount += 1;
      }
      const completedAt = this.dependencies.clock.now().toISOString();
      const run: CaseCaptureCleanupRunInput = {
        ...counts,
        completedAt,
        cutoffAt,
        id: this.dependencies.ids.next(),
        ...(nextCursor ? { nextCursor } : {}),
        ...(scanCursor ? { scanCursor } : {}),
        startedAt,
        status: "completed",
      };
      await this.repository.recordCleanupRun(run);
      return run;
    } catch (error) {
      const failedAt = this.dependencies.clock.now().toISOString();
      counts.skippedCount += Math.max(
        0,
        counts.scannedCount -
          counts.referencedCount -
          counts.deletedCount -
          counts.skippedCount,
      );
      await this.repository.recordCleanupRun({
        ...counts,
        completedAt: failedAt,
        cutoffAt,
        errorCode: "case_capture_orphan_cleanup_failed",
        errorMessage: safeErrorMessage(error),
        id: this.dependencies.ids.next(),
        ...(nextCursor ? { nextCursor } : {}),
        ...(scanCursor ? { scanCursor } : {}),
        startedAt,
        status: "failed",
      });
      throw error;
    }
  }
}

export function parseCaseCaptureObjectKey(
  objectKey: string,
): { captureId: string; caseId: string; workspaceId: string } | null {
  const parts = objectKey.split("/");
  if (parts.length !== 5 || parts[0] !== "case-captures") return null;
  const [workspacePart, casePart, capturePart, leaf] = parts.slice(1);
  if (!workspacePart || !casePart || !capturePart || !leaf) return null;
  if (!/^(?:[0-9a-f]{64}\.snapshot|dom-[0-9a-f]{64}\.html|pdf-[0-9a-f]{64}\.pdf|response_headers-[0-9a-f]{64}\.headers\.json|screenshot-[0-9a-f]{64}\.png|snapshot-[0-9a-f]{64}\.snapshot)$/u.test(leaf)) {
    return null;
  }
  try {
    const workspaceId = decodeURIComponent(workspacePart);
    const caseId = decodeURIComponent(casePart);
    const captureId = decodeURIComponent(capturePart);
    if (
      !workspaceId || !caseId || !captureId ||
      encodeURIComponent(workspaceId) !== workspacePart ||
      encodeURIComponent(caseId) !== casePart ||
      encodeURIComponent(captureId) !== capturePart
    ) return null;
    return { captureId, caseId, workspaceId };
  } catch {
    return null;
  }
}

function safeErrorMessage(error: unknown): string {
  const category = error instanceof Error
    ? error.name.replace(/[^A-Za-z0-9_.-]/gu, "").slice(0, 100)
    : "UnknownError";
  return `캡처 고아 객체 정리 실행에 실패했습니다. (${category || "Error"})`;
}
