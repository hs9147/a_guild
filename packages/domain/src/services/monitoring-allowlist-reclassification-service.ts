import type {
  ReclassifyMonitoringAllowlistEntryResponse,
} from "@artist-guild/contracts";

import {
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { monitoringDomainMatches } from "../model/monitoring-allowlist-entry.js";
import type { WorkDependencies } from "../model/work.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { MonitoringAllowlistRepository } from "../ports/monitoring-allowlist-repository.js";

export class MonitoringAllowlistReclassificationService {
  constructor(
    private readonly entries: MonitoringAllowlistRepository,
    private readonly detections: DetectionRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async reclassify(
    workspaceId: string,
    entryId: string,
  ): Promise<ReclassifyMonitoringAllowlistEntryResponse> {
    const normalizedWorkspaceId = required(
      workspaceId,
      "작업공간 식별자",
    );
    const normalizedEntryId = required(
      entryId,
      "허용 목록 식별자",
    );
    const entry = await this.entries.findById(
      normalizedWorkspaceId,
      normalizedEntryId,
    );

    if (!entry) {
      throw new DomainNotFoundError(
        "허용 목록 항목을 찾을 수 없습니다.",
      );
    }

    const detections = await this.detections.findAllByWorkspace(
      normalizedWorkspaceId,
      entry.workId,
    );
    const candidates = detections.filter(
      (detection) =>
        detection.reviewStatus === "pending" &&
        monitoringDomainMatches(detection.domain, entry),
    );
    let authorized = 0;

    for (const candidate of candidates) {
      const reviewedAt =
        this.dependencies.clock.now().toISOString();
      const event = createOutboxEvent(
        {
          aggregateId: candidate.id,
          aggregateType: "detection",
          occurredAt: reviewedAt,
          payload: {
            allowlistEntryId: entry.id,
            reviewStatus: "authorized",
            workId: candidate.workId,
          },
          type: "detection.reviewed",
          workspaceId: normalizedWorkspaceId,
        },
        this.dependencies,
      );
      const updated = await this.detections.authorizeIfPending(
        normalizedWorkspaceId,
        candidate.id,
        `허용 도메인 소급 판정: ${entry.domain} (${entry.id})`,
        reviewedAt,
        event,
      );

      if (updated) {
        authorized += 1;
      }
    }

    return {
      authorized,
      scanned: candidates.length,
    };
  }
}

function required(value: string, label: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new DomainValidationError(`${label}가 필요합니다.`);
  }

  return normalized;
}
