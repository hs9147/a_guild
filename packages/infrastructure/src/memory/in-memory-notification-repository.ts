import type {
  NotificationDeliveryResponse,
  NotificationResponse,
} from "@artist-guild/contracts";
import type {
  ClaimNotificationEmailDeliveriesInput,
  ClaimedNotificationEmailDelivery,
  CompleteNotificationEmailDeliveryInput,
  FailNotificationEmailDeliveryInput,
  FindDueLicenseExpirationsInput,
  LicenseExpirationNotificationCandidate,
  Notification,
  NotificationPreferenceSnapshot,
  NotificationRepository,
  OutboxEvent,
} from "@artist-guild/domain";

interface ClaimState {
  availableAt: string;
  claimedBy?: string;
  claimedUntil?: string;
}

export class InMemoryNotificationRepository
  implements NotificationRepository
{
  private readonly candidates: LicenseExpirationNotificationCandidate[] = [];
  private readonly claims = new Map<string, ClaimState>();
  private readonly notifications = new Map<string, NotificationResponse>();
  private readonly preferences = new Map<string, NotificationPreferenceSnapshot>();

  seedDueLicenseExpiration(
    candidate: LicenseExpirationNotificationCandidate,
  ): void {
    this.candidates.push(structuredClone(candidate));
  }

  async getPreference(workspaceId: string, subject: string) {
    const item = this.preferences.get(preferenceKey(workspaceId, subject));
    return item ? structuredClone(item) : null;
  }

  async savePreference(preference: NotificationPreferenceSnapshot) {
    this.preferences.set(
      preferenceKey(preference.workspaceId, preference.subject),
      structuredClone(preference),
    );
  }

  async create(
    notification: Notification,
    _events: readonly OutboxEvent[] = [],
  ): Promise<{ created: boolean; item: NotificationResponse }> {
    const item = notification.snapshot();
    const existing = [...this.notifications.values()].find(
      (stored) =>
        stored.workspaceId === item.workspaceId &&
        stored.dedupeKey === item.dedupeKey,
    );
    if (existing) {
      return { created: false, item: structuredClone(existing) };
    }
    this.notifications.set(item.id, structuredClone(item));
    for (const delivery of item.deliveries) {
      if (delivery.channel === "email") {
        this.claims.set(delivery.id, { availableAt: delivery.createdAt });
      }
    }
    return { created: true, item: structuredClone(item) };
  }

  async save(
    notification: Notification,
    _events: readonly OutboxEvent[] = [],
  ): Promise<NotificationResponse> {
    const item = notification.snapshot();
    const stored = this.notifications.get(item.id);
    if (!stored) {
      throw new Error("알림 저장 대상을 찾을 수 없습니다.");
    }
    if (stored.readAt) return structuredClone(stored);
    this.notifications.set(item.id, structuredClone(item));
    return structuredClone(item);
  }

  async findAllForRecipient(
    workspaceId: string,
    recipientSubject: string,
    limit: number,
  ) {
    return [...this.notifications.values()]
      .filter(
        (item) =>
          item.workspaceId === workspaceId &&
          item.recipientSubject === recipientSubject,
      )
      .sort(
        (left, right) =>
          right.occurredAt.localeCompare(left.occurredAt) ||
          right.id.localeCompare(left.id),
      )
      .slice(0, limit)
      .map((item) => structuredClone(item));
  }

  async findByIdForRecipient(
    workspaceId: string,
    notificationId: string,
    recipientSubject: string,
  ) {
    const item = this.notifications.get(notificationId);
    return item?.workspaceId === workspaceId &&
      item.recipientSubject === recipientSubject
      ? structuredClone(item)
      : null;
  }

  async findDueLicenseExpirations(
    input: FindDueLicenseExpirationsInput,
  ) {
    const at = new Date(input.at).getTime();
    return this.candidates
      .filter((candidate) => {
        if (
          !candidate.preference.licenseExpiryInApp &&
          !candidate.preference.licenseExpiryEmail
        ) {
          return false;
        }
        const until = new Date(candidate.validUntil).getTime();
        const horizon =
          at + candidate.preference.licenseExpiryLeadDays * 86_400_000;
        const dedupe = `license-expiry:${candidate.licenseId}:r${candidate.licenseRevisionNumber}:${new Date(candidate.validUntil).toISOString()}`;
        return (
          until > at &&
          until <= horizon &&
          ![...this.notifications.values()].some(
            (item) =>
              item.workspaceId === candidate.workspaceId &&
              item.dedupeKey === dedupe,
          )
        );
      })
      .sort(
        (left, right) =>
          left.validUntil.localeCompare(right.validUntil) ||
          left.licenseId.localeCompare(right.licenseId),
      )
      .slice(0, input.limit)
      .map((item) => structuredClone(item));
  }

  async claimEmailDeliveries(
    input: ClaimNotificationEmailDeliveriesInput,
  ): Promise<ClaimedNotificationEmailDelivery[]> {
    const result: ClaimedNotificationEmailDelivery[] = [];
    const ordered = [...this.notifications.values()].sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt),
    );
    for (const notification of ordered) {
      for (const delivery of notification.deliveries) {
        if (result.length >= input.limit) return result;
        const claim = this.claims.get(delivery.id);
        if (
          delivery.channel !== "email" ||
          delivery.status === "sent" ||
          delivery.attempts >= input.maxAttempts ||
          !claim ||
          claim.availableAt > input.now ||
          (claim.claimedUntil && claim.claimedUntil > input.now)
        ) {
          continue;
        }
        delivery.attempts += 1;
        delivery.status = "pending";
        delivery.updatedAt = input.now;
        delete delivery.lastError;
        claim.claimedBy = input.workerId;
        claim.claimedUntil = input.claimedUntil;
        result.push({
          delivery: structuredClone(delivery),
          notification: structuredClone(notification),
        });
      }
    }
    return result;
  }

  async completeEmailDelivery(
    input: CompleteNotificationEmailDeliveryInput,
    _event: OutboxEvent,
  ): Promise<void> {
    const { delivery, notification } = this.claimedDelivery(
      input.workspaceId,
      input.deliveryId,
      input.workerId,
    );
    delivery.provider = input.provider;
    delivery.providerMessageId = input.providerMessageId;
    delivery.sentAt = input.sentAt;
    delivery.status = "sent";
    delivery.updatedAt = input.sentAt;
    delete delivery.lastError;
    this.notifications.set(notification.id, notification);
    this.claims.delete(delivery.id);
  }

  async failEmailDelivery(
    input: FailNotificationEmailDeliveryInput,
    _event: OutboxEvent,
  ): Promise<void> {
    const { delivery, notification } = this.claimedDelivery(
      input.workspaceId,
      input.deliveryId,
      input.workerId,
    );
    delivery.lastError = input.error;
    delivery.status = "failed";
    delivery.updatedAt = input.failedAt;
    this.notifications.set(notification.id, notification);
    this.claims.set(delivery.id, { availableAt: input.availableAt });
  }

  private claimedDelivery(
    workspaceId: string,
    deliveryId: string,
    workerId: string,
  ): { delivery: NotificationDeliveryResponse; notification: NotificationResponse } {
    const notification = [...this.notifications.values()].find(
      (item) =>
        item.workspaceId === workspaceId &&
        item.deliveries.some((delivery) => delivery.id === deliveryId),
    );
    const delivery = notification?.deliveries.find(
      (item) => item.id === deliveryId,
    );
    const claim = this.claims.get(deliveryId);
    if (!notification || !delivery || claim?.claimedBy !== workerId) {
      throw new Error("알림 이메일 발송 claim을 찾을 수 없습니다.");
    }
    return { delivery, notification };
  }
}

function preferenceKey(workspaceId: string, subject: string): string {
  return `${workspaceId}\u0000${subject}`;
}
