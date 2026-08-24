import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  defaultNotificationPreference,
  Notification,
  presentNotificationPreference,
} from "../model/notification.js";
import type { WorkDependencies } from "../model/work.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { NotificationRepository } from "../ports/notification-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";
import type { WorkspaceRepository } from "../ports/workspace-repository.js";

export interface DetectionNotificationResult {
  created: number;
  recipients: number;
  skipped: number;
}

export class DetectionNotificationService {
  constructor(
    private readonly notifications: Pick<
      NotificationRepository,
      "create" | "getPreference"
    >,
    private readonly detections: Pick<DetectionRepository, "findById">,
    private readonly works: Pick<WorkRepository, "findById">,
    private readonly workspaces: Pick<WorkspaceRepository, "listMemberships">,
    private readonly dependencies: WorkDependencies,
  ) {}

  async notify(
    workspaceId: string,
    detectionId: string,
  ): Promise<DetectionNotificationResult> {
    const detection = await this.detections.findById(workspaceId, detectionId);
    if (!detection) {
      throw new DomainNotFoundError("알림 대상 탐지를 찾을 수 없습니다.");
    }
    const work = await this.works.findById(workspaceId, detection.workId);
    if (!work) {
      throw new DomainNotFoundError("알림 대상 작품을 찾을 수 없습니다.");
    }
    const memberships = await this.workspaces.listMemberships(workspaceId);
    let created = 0;
    let skipped = 0;
    for (const membership of memberships) {
      const stored = await this.notifications.getPreference(
        workspaceId,
        membership.subject,
      );
      const preference = stored
        ? presentNotificationPreference(stored)
        : defaultNotificationPreference(workspaceId, membership.subject);
      if (
        !preference.detectionCreatedInApp &&
        !preference.detectionCreatedEmail
      ) {
        skipped += 1;
        continue;
      }
      const notification = Notification.createDetection(
        {
          detectionId: detection.id,
          domain: detection.domain,
          occurredAt: detection.firstSeenAt,
          preference,
          recipientSubject: membership.subject,
          workId: work.id,
          workTitle: work.title,
          workspaceId,
        },
        this.dependencies,
      );
      const snapshot = notification.snapshot();
      const result = await this.notifications.create(notification, [
        createOutboxEvent(
          {
            aggregateId: snapshot.id,
            aggregateType: "notification",
            occurredAt: snapshot.occurredAt,
            payload: {
              detectionId: detection.id,
              type: snapshot.type,
              workId: work.id,
            },
            type: "notification.created",
            workspaceId,
          },
          this.dependencies,
        ),
      ]);
      if (result.created) created += 1;
      else skipped += 1;
    }
    return { created, recipients: memberships.length, skipped };
  }
}
