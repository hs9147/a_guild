import type {
  NotificationPreferenceResponse,
  NotificationResponse,
  UpdateNotificationPreferenceRequest,
} from "@artist-guild/contracts";

import { DomainNotFoundError, DomainValidationError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  defaultNotificationPreference,
  Notification,
  presentNotificationPreference,
  updateNotificationPreference,
} from "../model/notification.js";
import type { WorkDependencies } from "../model/work.js";
import type { LicenseRepository } from "../ports/license-repository.js";
import type { NotificationRepository } from "../ports/notification-repository.js";

export class NotificationService {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly dependencies: WorkDependencies,
    private readonly licenses: LicenseRepository,
  ) {}

  async getPreference(
    workspaceId: string,
    subject: string,
  ): Promise<NotificationPreferenceResponse> {
    const stored = await this.repository.getPreference(workspaceId, subject);
    return stored
      ? presentNotificationPreference(stored)
      : defaultNotificationPreference(workspaceId, subject);
  }

  async updatePreference(
    workspaceId: string,
    subject: string,
    input: UpdateNotificationPreferenceRequest,
  ): Promise<NotificationPreferenceResponse> {
    if (Object.keys(input).length === 0) {
      throw new DomainValidationError("변경할 알림 설정이 필요합니다.");
    }
    const stored = await this.repository.getPreference(workspaceId, subject);
    const current = stored
      ? presentNotificationPreference(stored)
      : defaultNotificationPreference(workspaceId, subject);
    const preference = updateNotificationPreference(
      current,
      input,
      this.dependencies.clock.now(),
      stored?.createdAt,
    );
    await this.repository.savePreference(preference);
    return presentNotificationPreference(preference);
  }

  async list(
    workspaceId: string,
    subject: string,
    limit = 100,
  ): Promise<NotificationResponse[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
      throw new DomainValidationError("알림 조회 개수가 올바르지 않습니다.");
    }
    return this.withRenewalResolutions(
      workspaceId,
      await this.repository.findAllForRecipient(workspaceId, subject, limit),
    );
  }

  async markRead(
    workspaceId: string,
    notificationId: string,
    subject: string,
  ): Promise<NotificationResponse> {
    const stored = await this.repository.findByIdForRecipient(
      workspaceId,
      notificationId,
      subject,
    );
    if (!stored) {
      throw new DomainNotFoundError("알림을 찾을 수 없습니다.");
    }
    const notification = Notification.restore(stored);
    if (!notification.markRead(this.dependencies.clock.now())) {
      return (await this.withRenewalResolutions(workspaceId, [stored]))[0]!;
    }
    const snapshot = notification.snapshot();
    const readAt = snapshot.readAt;
    if (!readAt) {
      throw new Error("읽음 처리된 알림에 읽음 시각이 없습니다.");
    }
    const saved = await this.repository.save(notification, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "notification",
          occurredAt: readAt,
          payload: {
            ...(snapshot.detectionId
              ? { detectionId: snapshot.detectionId }
              : {}),
            ...(snapshot.licenseId ? { licenseId: snapshot.licenseId } : {}),
            type: snapshot.type,
            ...(snapshot.workId ? { workId: snapshot.workId } : {}),
          },
          type: "notification.read",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return (await this.withRenewalResolutions(workspaceId, [saved]))[0]!;
  }

  private async withRenewalResolutions(
    workspaceId: string,
    notifications: NotificationResponse[],
  ): Promise<NotificationResponse[]> {
    if (notifications.length === 0) return [];
    const licenseIds = notifications.flatMap((notification) =>
      notification.type === "license_expiring" && notification.licenseId
        ? [notification.licenseId]
        : [],
    );
    if (licenseIds.length === 0) return structuredClone(notifications);
    const resolutions = await this.licenses.findRenewalResolutions(
      workspaceId,
      licenseIds,
    );
    const byLicense = new Map(
      resolutions.map((resolution) => [resolution.licenseId, resolution]),
    );
    return notifications.map((notification) => {
      const resolution = notification.licenseId
        ? byLicense.get(notification.licenseId)
        : undefined;
      return {
        ...structuredClone(notification),
        ...(resolution
          ? {
              resolution: {
                at: resolution.acceptedAt,
                licenseId: resolution.resolvedByLicenseId,
                type: "license_renewed" as const,
              },
            }
          : {}),
      };
    });
  }
}
