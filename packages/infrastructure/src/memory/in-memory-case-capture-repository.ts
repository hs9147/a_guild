import type {
  AllocateCaseCaptureInput,
  CaseCapture,
  CaseCaptureRepository,
  CaseCaptureSnapshot,
} from "@artist-guild/domain";
import {
  CaseCapture as CaseCaptureAggregate,
  DomainConflictError,
} from "@artist-guild/domain";

export class InMemoryCaseCaptureRepository
  implements CaseCaptureRepository
{
  private readonly captures = new Map<string, CaseCaptureSnapshot>();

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
}
