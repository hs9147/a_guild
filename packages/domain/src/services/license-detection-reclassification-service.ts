import type {
  LicenseDomainRule,
  ReclassifyLicenseDetectionsResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { monitoringDomainMatches } from "../model/monitoring-allowlist-entry.js";
import type { WorkDependencies } from "../model/work.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { LicenseRepository } from "../ports/license-repository.js";

export class LicenseDetectionReclassificationService {
  constructor(
    private readonly licenses: LicenseRepository,
    private readonly detections: DetectionRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async reclassify(
    workspaceId: string,
    licenseId: string,
  ): Promise<ReclassifyLicenseDetectionsResponse> {
    const normalizedWorkspaceId = required(
      workspaceId,
      "작업공간 식별자",
    );
    const normalizedLicenseId = required(
      licenseId,
      "라이선스 식별자",
    );
    const license = await this.licenses.findById(
      normalizedWorkspaceId,
      normalizedLicenseId,
    );
    if (!license) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }
    if (!license.acceptedAt) {
      throw new DomainConflictError(
        "수락 이력이 있는 라이선스만 탐지를 소급 판정할 수 있습니다.",
      );
    }
    const effectiveUntil =
      license.revokedAt && license.revokedAt < license.validUntil
        ? license.revokedAt
        : license.validUntil;
    const detections = await this.detections.findAllByWorkspace(
      normalizedWorkspaceId,
      license.workId,
    );
    const candidates = detections.flatMap((detection) => {
      if (
        detection.reviewStatus !== "pending" ||
        detection.detectedAt < license.validFrom ||
        detection.detectedAt >= effectiveUntil
      ) {
        return [];
      }
      const rule = bestDomainMatch(detection.domain, license.domains);
      return rule ? [{ detection, rule }] : [];
    });
    let authorized = 0;

    for (const { detection, rule } of candidates) {
      const reviewedAt = this.dependencies.clock.now().toISOString();
      const event = createOutboxEvent(
        {
          aggregateId: detection.id,
          aggregateType: "detection",
          occurredAt: reviewedAt,
          payload: {
            licenseId: license.id,
            reviewStatus: "authorized",
            workId: detection.workId,
          },
          type: "detection.reviewed",
          workspaceId: normalizedWorkspaceId,
        },
        this.dependencies,
      );
      const updated = await this.detections.authorizeIfPending(
        normalizedWorkspaceId,
        detection.id,
        `라이선스 소급 판정: ${license.id} (${rule.domain})`,
        reviewedAt,
        event,
      );
      if (updated) authorized += 1;
    }

    return { authorized, scanned: candidates.length };
  }
}

function bestDomainMatch(
  domain: string,
  rules: LicenseDomainRule[],
): LicenseDomainRule | undefined {
  return rules
    .filter((rule) => monitoringDomainMatches(domain, rule))
    .sort(
      (left, right) =>
        right.domain.length - left.domain.length ||
        Number(left.includeSubdomains) - Number(right.includeSubdomains),
    )[0];
}

function required(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new DomainValidationError(`${label}가 필요합니다.`);
  }
  return normalized;
}
