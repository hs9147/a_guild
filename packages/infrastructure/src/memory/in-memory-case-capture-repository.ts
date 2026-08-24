import type {
  AllocateCaseCaptureInput,
  CaseCapture,
  CaseCaptureRepository,
  CaseCaptureCleanupRunInput,
  CaseCaptureOperationsMetrics,
  CaseCaptureSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import {
  CaseCapture as CaseCaptureAggregate,
  DomainConflictError,
} from "@artist-guild/domain";

export class InMemoryCaseCaptureRepository
  implements CaseCaptureRepository
{
  private readonly captures = new Map<string, CaseCaptureSnapshot>();
  readonly recordedEvents: OutboxEvent[] = [];
  readonly cleanupRuns: CaseCaptureCleanupRunInput[] = [];

  async createRequested(
    input: AllocateCaseCaptureInput,
  ): Promise<CaseCaptureSnapshot> {
    const versionNumber =
      Math.max(
        0,
        ...[...this.captures.values()]
          .filter(
            (item) =>
              item.workspaceId === input.workspaceId &&
              item.caseId === input.caseId &&
              item.sourceUrl === input.sourceUrl,
          )
          .map((item) => item.versionNumber),
      ) + 1;
    const capture = CaseCaptureAggregate.request({
      ...input,
      versionNumber,
    });
    const snapshot = capture.snapshot();
    this.captures.set(snapshot.id, snapshot);
    return structuredClone(snapshot);
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseCaptureSnapshot[]> {
    return [...this.captures.values()]
      .filter(
        (item) =>
          item.workspaceId === workspaceId && item.caseId === caseId,
      )
      .sort(
        (left, right) =>
          right.requestedAt.localeCompare(left.requestedAt) ||
          left.sourceUrl.localeCompare(right.sourceUrl) ||
          right.versionNumber - left.versionNumber ||
          right.id.localeCompare(left.id),
      )
      .map((item) => structuredClone(item));
  }

  async findById(
    workspaceId: string,
    captureId: string,
  ): Promise<CaseCaptureSnapshot | null> {
    const item = this.captures.get(captureId);
    return item?.workspaceId === workspaceId
      ? structuredClone(item)
      : null;
  }

  async isObjectReferenced(
    workspaceId: string,
    objectKey: string,
  ): Promise<boolean> {
    return [...this.captures.values()].some(
      (capture) =>
        capture.workspaceId === workspaceId &&
        (capture.objectKey === objectKey ||
          capture.artifacts?.some(
            (artifact) => artifact.objectKey === objectKey,
          )),
    );
  }

  async latestCleanupCursor(): Promise<string | undefined> {
    const latest = this.cleanupRuns.at(-1);
    return latest?.status === "completed"
      ? latest.nextCursor
      : latest?.scanCursor;
  }

  async latestCleanupRun(): Promise<CaseCaptureCleanupRunInput | null> {
    const latest = this.cleanupRuns.at(-1);
    return latest ? structuredClone(latest) : null;
  }

  async metrics(
    workspaceId: string,
    since: string,
  ): Promise<CaseCaptureOperationsMetrics> {
    const captures = [...this.captures.values()].filter(
      (capture) => capture.workspaceId === workspaceId,
    );
    const requested = captures.filter(
      (capture) => capture.status === "requested",
    );
    return {
      capturedRecent: captures.filter(
        (capture) =>
          capture.status === "captured" &&
          (capture.completedAt ?? capture.updatedAt) >= since,
      ).length,
      failedRecent: captures.filter(
        (capture) =>
          capture.status === "failed" &&
          (capture.completedAt ?? capture.updatedAt) >= since,
      ).length,
      ...(requested.length > 0
        ? {
            oldestRequestedAt: requested
              .map((capture) => capture.requestedAt)
              .sort()[0],
          }
        : {}),
      requested: requested.length,
    };
  }

  async recordCleanupRun(input: CaseCaptureCleanupRunInput): Promise<void> {
    this.cleanupRuns.push(structuredClone(input));
  }

  async save(capture: CaseCapture): Promise<void> {
    const snapshot = capture.snapshot();
    const existing = this.captures.get(snapshot.id);

    if (!existing || existing.workspaceId !== snapshot.workspaceId) {
      throw new DomainConflictError("캡처 요청 저장 상태가 일치하지 않습니다.");
    }

    if (existing.status !== "requested") {
      if (JSON.stringify(existing) === JSON.stringify(snapshot)) {
        return;
      }
      throw new DomainConflictError("완료된 캡처 기록은 변경할 수 없습니다.");
    }

    this.captures.set(snapshot.id, structuredClone(snapshot));
  }

  async recordEvents(
    workspaceId: string,
    events: readonly OutboxEvent[],
  ): Promise<void> {
    if (events.some((event) => event.workspaceId !== workspaceId)) {
      throw new DomainConflictError("캡처 감사 이벤트 작업공간이 일치하지 않습니다.");
    }
    this.recordedEvents.push(...structuredClone(events));
  }
}
