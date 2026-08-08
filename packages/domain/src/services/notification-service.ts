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
import type { NotificationRepository } from "../ports/notification-repository.js";

export class NotificationService {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly dependencies: WorkDependencies,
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

  list(
    workspaceId: string,
    subject: string,
    limit = 100,
  ): Promise<NotificationResponse[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
      throw new DomainValidationError("알림 조회 개수가 올바르지 않습니다.");
    }
    return this.repository.findAllForRecipient(workspaceId, subject, limit);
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
    if (!notification.markRead(this.dependencies.clock.now())) return stored;
    const snapshot = notification.snapshot();
    const readAt = snapshot.readAt;
    if (!readAt) {
      throw new Error("읽음 처리된 알림에 읽음 시각이 없습니다.");
    }
    return this.repository.save(notification, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "notification",
          occurredAt: readAt,
          payload: {
            licenseId: snapshot.licenseId,
            type: snapshot.type,
          },
          type: "notification.read",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
  }
}
