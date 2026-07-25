import type {
  DetectionResponse,
  DetectionReviewStatus,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
} from "../errors.js";
import {
  Detection,
  detectionDedupeKey,
  type DetectionDependencies,
  type RecordDetectionCommand,
} from "../model/detection.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";

export class MonitoringService {
  constructor(
    private readonly works: WorkRepository,
    private readonly detections: DetectionRepository,
    private readonly dependencies: DetectionDependencies,
  ) {}

  async record(command: RecordDetectionCommand): Promise<DetectionResponse> {
    const work = await this.works.findById(command.workspaceId, command.workId);

    if (!work) {
      throw new DomainNotFoundError("탐지 대상 작품을 찾을 수 없습니다.");
    }

    if (work.status !== "active") {
      throw new DomainConflictError(
        "활성 상태인 작품에만 탐지 결과를 기록할 수 있습니다.",
      );
    }

    const dedupeKey = detectionDedupeKey(
      command.provider,
      command.workId,
      command.sourceUrl,
    );
    const existing = await this.detections.findByDedupeKey(
      command.workspaceId,
      dedupeKey,
    );
    const detection = existing
      ? Detection.restore(existing)
      : Detection.create(command, this.dependencies);

    if (existing) {
      detection.recordOccurrence(command, this.dependencies.clock);
    }

    await this.detections.save(detection);
    return detection.snapshot();
  }

  list(
    workspaceId: string,
    workId?: string,
  ): Promise<DetectionResponse[]> {
    return this.detections.findAllByWorkspace(workspaceId, workId);
  }

  async review(
    workspaceId: string,
    detectionId: string,
    status: Exclude<DetectionReviewStatus, "pending">,
    note?: string,
  ): Promise<DetectionResponse> {
    const snapshot = await this.detections.findById(workspaceId, detectionId);

    if (!snapshot) {
      throw new DomainNotFoundError("탐지 결과를 찾을 수 없습니다.");
    }

    const detection = Detection.restore(snapshot);
    detection.review(status, note, this.dependencies.clock);
    await this.detections.save(detection);
    return detection.snapshot();
  }
}
