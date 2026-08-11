import type {
  NotificationDeliveryResponse,
  NotificationResponse,
} from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  LicenseExpirationNotificationCandidate,
  Notification,
  NotificationPreferenceSnapshot,
} from "../model/notification.js";

export interface FindDueLicenseExpirationsInput {
  at: string;
  limit: number;
}

export interface ClaimNotificationEmailDeliveriesInput {
  claimedUntil: string;
  limit: number;
  maxAttempts: number;
  now: string;
  workerId: string;
}

export interface ClaimedNotificationEmailDelivery {
  delivery: NotificationDeliveryResponse;
  notification: NotificationResponse;
}

export interface CompleteNotificationEmailDeliveryInput {
  deliveryId: string;
  provider: string;
  providerMessageId: string;
  sentAt: string;
  workerId: string;
  workspaceId: string;
}

export interface FailNotificationEmailDeliveryInput {
  availableAt: string;
  deliveryId: string;
  error: string;
  failedAt: string;
  workerId: string;
  workspaceId: string;
}

export interface NotificationRepository {
  claimEmailDeliveries(
    input: ClaimNotificationEmailDeliveriesInput,
  ): Promise<ClaimedNotificationEmailDelivery[]>;
  completeEmailDelivery(
    input: CompleteNotificationEmailDeliveryInput,
    event: OutboxEvent,
  ): Promise<void>;
  create(
    notification: Notification,
    events?: readonly OutboxEvent[],
  ): Promise<{ created: boolean; item: NotificationResponse }>;
  failEmailDelivery(
    input: FailNotificationEmailDeliveryInput,
    event: OutboxEvent,
  ): Promise<void>;
  findAllForRecipient(
    workspaceId: string,
    recipientSubject: string,
    limit: number,
  ): Promise<NotificationResponse[]>;
  findByIdForRecipient(
    workspaceId: string,
    notificationId: string,
    recipientSubject: string,
  ): Promise<NotificationResponse | null>;
  findDueLicenseExpirations(
    input: FindDueLicenseExpirationsInput,
  ): Promise<LicenseExpirationNotificationCandidate[]>;
  getPreference(
    workspaceId: string,
    subject: string,
  ): Promise<NotificationPreferenceSnapshot | null>;
  save(
    notification: Notification,
    events?: readonly OutboxEvent[],
  ): Promise<NotificationResponse>;
  savePreference(preference: NotificationPreferenceSnapshot): Promise<void>;
}
