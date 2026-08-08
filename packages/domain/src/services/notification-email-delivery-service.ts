import { DomainValidationError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import type { WorkDependencies } from "../model/work.js";
import type { NotificationEmailProvider } from "../ports/notification-email-provider.js";
import type { NotificationRepository } from "../ports/notification-repository.js";

export interface NotificationEmailDeliveryServiceOptions {
  batchSize?: number;
  leaseMs?: number;
  maxAttempts?: number;
  retryBaseDelayMs?: number;
  workerId: string;
}

export interface NotificationEmailDeliveryBatchResult {
  claimed: number;
  failed: number;
  sent: number;
}

export class NotificationEmailDeliveryService {
  private readonly batchSize: number;
  private readonly leaseMs: number;
  private readonly maxAttempts: number;
  private readonly retryBaseDelayMs: number;
  private readonly workerId: string;

  constructor(
    private readonly repository: Pick<
      NotificationRepository,
      "claimEmailDeliveries" | "completeEmailDelivery" | "failEmailDelivery"
    >,
    private readonly provider: NotificationEmailProvider,
    private readonly dependencies: WorkDependencies,
    options: NotificationEmailDeliveryServiceOptions,
  ) {
    this.workerId = required(options.workerId, "알림 worker 식별자", 200);
    this.batchSize = bounded(options.batchSize, 50, 1, 200, "배치 크기");
    this.leaseMs = bounded(options.leaseMs, 60_000, 1_000, 3_600_000, "lease");
    this.maxAttempts = bounded(options.maxAttempts, 5, 1, 20, "최대 시도 횟수");
    this.retryBaseDelayMs = bounded(
      options.retryBaseDelayMs,
      60_000,
      1_000,
      86_400_000,
      "재시도 지연",
    );
  }

  async dispatchBatch(): Promise<NotificationEmailDeliveryBatchResult> {
    const now = this.dependencies.clock.now();
    const claimed = await this.repository.claimEmailDeliveries({
      claimedUntil: new Date(now.getTime() + this.leaseMs).toISOString(),
      limit: this.batchSize,
      maxAttempts: this.maxAttempts,
      now: now.toISOString(),
      workerId: this.workerId,
    });
    let failed = 0;
    let sent = 0;
    for (const item of claimed) {
      const recipient = item.delivery.recipientAddress;
      try {
        if (!recipient) throw new Error("알림 수신 이메일이 없습니다.");
        const result = await this.provider.send({
          body: item.notification.body,
          idempotencyKey: item.delivery.id,
          notificationId: item.notification.id,
          subject: item.notification.title,
          to: recipient,
          workspaceId: item.notification.workspaceId,
        });
        await this.repository.completeEmailDelivery(
          {
            deliveryId: item.delivery.id,
            provider: this.provider.providerId,
            providerMessageId: result.providerMessageId,
            sentAt: result.sentAt,
            workerId: this.workerId,
            workspaceId: item.notification.workspaceId,
          },
          this.event(
            item.notification.id,
            item.notification.workspaceId,
            item.delivery.id,
            "notification.delivery.sent",
            result.sentAt,
            item.delivery.attempts,
          ),
        );
        sent += 1;
      } catch (error) {
        const failedAt = this.dependencies.clock.now();
        const delay =
          this.retryBaseDelayMs *
          2 ** Math.min(item.delivery.attempts - 1, 10);
        await this.repository.failEmailDelivery(
          {
            availableAt: new Date(failedAt.getTime() + delay).toISOString(),
            deliveryId: item.delivery.id,
            error: safeError(error),
            failedAt: failedAt.toISOString(),
            workerId: this.workerId,
            workspaceId: item.notification.workspaceId,
          },
          this.event(
            item.notification.id,
            item.notification.workspaceId,
            item.delivery.id,
            "notification.delivery.failed",
            failedAt.toISOString(),
            item.delivery.attempts,
          ),
        );
        failed += 1;
      }
    }
    return { claimed: claimed.length, failed, sent };
  }

  private event(
    notificationId: string,
    workspaceId: string,
    deliveryId: string,
    type: "notification.delivery.failed" | "notification.delivery.sent",
    occurredAt: string,
    attempts: number,
  ) {
    return createOutboxEvent(
      {
        aggregateId: notificationId,
        aggregateType: "notification",
        occurredAt,
        payload: { attempts, channel: "email", deliveryId },
        type,
        workspaceId,
      },
      this.dependencies,
    );
  }
}

function bounded(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  field: string,
): number {
  const normalized = value ?? fallback;
  if (
    !Number.isSafeInteger(normalized) ||
    normalized < minimum ||
    normalized > maximum
  ) {
    throw new DomainValidationError(
      `알림 이메일 ${field}가 올바르지 않습니다.`,
    );
  }
  return normalized;
}

function required(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message
      .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/gu, "[redacted-email]")
      .trim()
      .slice(0, 2_000) || "알림 이메일 발송 실패"
  );
}
