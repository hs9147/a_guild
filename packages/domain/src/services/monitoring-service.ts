import type {
  DetectionResponse,
  DetectionReviewStatus,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  Detection,
  detectionDedupeKey,
  type DetectionDependencies,
  type RecordDetectionCommand,
} from "../model/detection.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";
import type { MonitoringAuthorizationMatcher } from "./monitoring-authorization-service.js";

export class MonitoringService {
  constructor(
    private readonly works: WorkRepository,
    private readonly detections: DetectionRepository,
    private readonly dependencies: DetectionDependencies,
    private readonly authorization?: MonitoringAuthorizationMatcher,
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

    const candidate = detection.snapshot();

    if (candidate.reviewStatus === "pending" && this.authorization) {
      const authorization = await this.authorization.match(
        candidate.workspaceId,
        candidate.workId,
        candidate.domain,
      );

      if (authorization) {
        detection.authorizeIfPending(
          authorization.reason ??
            `허용 도메인 자동 판정: ${authorization.domain}`,
          this.dependencies.clock,
        );
      }
    }

    const snapshot = detection.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "detection",
        occurredAt: existing
          ? snapshot.lastSeenAt
          : snapshot.createdAt,
        payload: {
          matchType: snapshot.matchType,
          occurrenceCount: snapshot.occurrenceCount,
          provider: snapshot.provider,
          reviewStatus: snapshot.reviewStatus,
          workId: snapshot.workId,
        },
        type: existing ? "detection.seen" : "detection.created",
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );

    await this.detections.save(detection, [event]);
    return snapshot;
  }

  list(
    workspaceId: string,
    workId?: string,
  ): Promise<DetectionResponse[]> {
    return this.detections.findAllByWorkspace(workspaceId, workId);
  }

  async get(
    workspaceId: string,
    detectionId: string,
  ): Promise<DetectionResponse> {
    const detection = await this.detections.findById(
      workspaceId,
      detectionId,
    );
    if (!detection) {
      throw new DomainNotFoundError("탐지 결과를 찾을 수 없습니다.");
    }
    return detection;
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
    const updated = detection.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: updated.id,
        aggregateType: "detection",
        occurredAt: updated.updatedAt,
        payload: {
          reviewStatus: updated.reviewStatus,
          workId: updated.workId,
        },
        type: "detection.reviewed",
        workspaceId: updated.workspaceId,
      },
      this.dependencies,
    );

    await this.detections.save(detection, [event]);
    return updated;
  }
}
