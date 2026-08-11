import { DomainValidationError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { Notification } from "../model/notification.js";
import type { WorkDependencies } from "../model/work.js";
import type { NotificationRepository } from "../ports/notification-repository.js";

export interface LicenseExpirationNotificationSchedulerOptions {
  batchSize?: number;
}

export interface LicenseExpirationNotificationSchedulerTickResult {
  candidates: number;
  created: number;
  failed: number;
  skipped: number;
  timestamp: string;
}

export class LicenseExpirationNotificationSchedulerService {
  private readonly batchSize: number;

  constructor(
    private readonly repository: Pick<
      NotificationRepository,
      "create" | "findDueLicenseExpirations"
    >,
    private readonly dependencies: WorkDependencies,
    options: LicenseExpirationNotificationSchedulerOptions = {},
  ) {
    const batchSize = options.batchSize ?? 100;
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
      throw new DomainValidationError(
        "만료 알림 scheduler 배치 크기는 1~1000 정수여야 합니다.",
      );
    }
    this.batchSize = batchSize;
  }

  async tick(): Promise<LicenseExpirationNotificationSchedulerTickResult> {
    const timestamp = this.dependencies.clock.now().toISOString();
    const candidates = await this.repository.findDueLicenseExpirations({
      at: timestamp,
      limit: this.batchSize,
    });
    let created = 0;
    let failed = 0;
    let skipped = 0;
    for (const candidate of candidates) {
      try {
        const notification = Notification.createLicenseExpiration(
          candidate,
          this.dependencies,
        );
        const snapshot = notification.snapshot();
        const result = await this.repository.create(notification, [
          createOutboxEvent(
            {
              aggregateId: snapshot.id,
              aggregateType: "notification",
              occurredAt: snapshot.occurredAt,
              payload: {
                licenseId: snapshot.licenseId,
                type: snapshot.type,
                validUntil: snapshot.validUntil,
              },
              type: "notification.created",
              workspaceId: snapshot.workspaceId,
            },
            this.dependencies,
          ),
        ]);
        if (result.created) created += 1;
        else skipped += 1;
      } catch {
        failed += 1;
      }
    }
    return {
      candidates: candidates.length,
      created,
      failed,
      skipped,
      timestamp,
    };
  }
}
