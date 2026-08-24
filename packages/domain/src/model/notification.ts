import type {
  NotificationDeliveryResponse,
  NotificationPreferenceResponse,
  NotificationResponse,
  UpdateNotificationPreferenceRequest,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";
import type { WorkDependencies } from "./work.js";

export const DEFAULT_LICENSE_EXPIRY_LEAD_DAYS = 14;

export interface NotificationPreferenceSnapshot
  extends NotificationPreferenceResponse {
  createdAt: string;
  updatedAt: string;
}

export interface LicenseExpirationNotificationCandidate {
  buyerName: string;
  licenseId: string;
  licenseRevisionNumber: number;
  preference: NotificationPreferenceResponse;
  recipientSubject: string;
  validUntil: string;
  workTitle: string;
  workspaceId: string;
}

export interface CreateLicenseExpirationNotificationCommand
  extends LicenseExpirationNotificationCandidate {}

export interface CreateDetectionNotificationCommand {
  detectionId: string;
  domain: string;
  occurredAt: string;
  preference: NotificationPreferenceResponse;
  recipientSubject: string;
  workId: string;
  workTitle: string;
  workspaceId: string;
}

export type NotificationSnapshot = NotificationResponse;

export class Notification {
  private constructor(private readonly state: NotificationSnapshot) {}

  static createLicenseExpiration(
    command: CreateLicenseExpirationNotificationCommand,
    dependencies: WorkDependencies,
  ): Notification {
    const now = dependencies.clock.now().toISOString();
    const validUntil = timestamp(command.validUntil, "라이선스 종료 시각");
    if (validUntil <= now) {
      throw new DomainConflictError(
        "이미 만료된 라이선스의 사전 알림은 생성할 수 없습니다.",
      );
    }
    const licenseId = required(command.licenseId, "라이선스 식별자", 200);
    const workspaceId = required(
      command.workspaceId,
      "작업공간 식별자",
      200,
    );
    const notificationId = dependencies.ids.next();
    const deliveries: NotificationDeliveryResponse[] = [];

    if (command.preference.licenseExpiryInApp) {
      deliveries.push({
        attempts: 1,
        channel: "in_app",
        createdAt: now,
        id: dependencies.ids.next(),
        notificationId,
        provider: "artist-guild",
        sentAt: now,
        status: "sent",
        updatedAt: now,
        workspaceId,
      });
    }
    if (command.preference.licenseExpiryEmail) {
      const email = normalizeEmail(command.preference.email);
      if (!email) {
        throw new DomainValidationError(
          "이메일 알림을 사용하려면 수신 이메일이 필요합니다.",
        );
      }
      deliveries.push({
        attempts: 0,
        channel: "email",
        createdAt: now,
        id: dependencies.ids.next(),
        notificationId,
        recipientAddress: email,
        status: "pending",
        updatedAt: now,
        workspaceId,
      });
    }
    if (deliveries.length === 0) {
      throw new DomainConflictError("활성화된 만료 알림 채널이 없습니다.");
    }
    deliveries.sort((left, right) => left.channel.localeCompare(right.channel));

    const workTitle = required(command.workTitle, "작품 제목", 200);
    const buyerName = required(command.buyerName, "구매자 이름", 200);
    return new Notification({
      body: `'${workTitle}' 작품의 ${buyerName} 라이선스가 ${validUntil.slice(0, 10)}에 만료됩니다. 갱신 또는 종료 절차를 확인해 주세요.`,
      createdAt: now,
      dedupeKey: licenseExpirationDedupeKey(
        licenseId,
        command.licenseRevisionNumber,
        validUntil,
      ),
      deliveries,
      id: notificationId,
      licenseId,
      occurredAt: now,
      recipientSubject: required(
        command.recipientSubject,
        "알림 수신 주체",
        500,
      ),
      title: "라이선스 만료 예정",
      type: "license_expiring",
      validUntil,
      workspaceId,
    });
  }

  static createDetection(
    command: CreateDetectionNotificationCommand,
    dependencies: WorkDependencies,
  ): Notification {
    const now = dependencies.clock.now().toISOString();
    const workspaceId = required(
      command.workspaceId,
      "작업공간 식별자",
      200,
    );
    const detectionId = required(
      command.detectionId,
      "탐지 식별자",
      200,
    );
    const workId = required(command.workId, "작품 식별자", 200);
    const recipientSubject = required(
      command.recipientSubject,
      "알림 수신 주체",
      500,
    );
    const notificationId = dependencies.ids.next();
    const deliveries: NotificationDeliveryResponse[] = [];

    if (command.preference.detectionCreatedInApp) {
      deliveries.push({
        attempts: 1,
        channel: "in_app",
        createdAt: now,
        id: dependencies.ids.next(),
        notificationId,
        provider: "artist-guild",
        sentAt: now,
        status: "sent",
        updatedAt: now,
        workspaceId,
      });
    }
    if (command.preference.detectionCreatedEmail) {
      const email = normalizeEmail(command.preference.email);
      if (!email) {
        throw new DomainValidationError(
          "이메일 알림을 사용하려면 수신 이메일이 필요합니다.",
        );
      }
      deliveries.push({
        attempts: 0,
        channel: "email",
        createdAt: now,
        id: dependencies.ids.next(),
        notificationId,
        recipientAddress: email,
        status: "pending",
        updatedAt: now,
        workspaceId,
      });
    }
    if (deliveries.length === 0) {
      throw new DomainConflictError("활성화된 탐지 알림 채널이 없습니다.");
    }
    deliveries.sort((left, right) => left.channel.localeCompare(right.channel));

    const workTitle = required(command.workTitle, "작품 제목", 200);
    const domain = required(command.domain, "탐지 도메인", 253).toLowerCase();
    return new Notification({
      body: `'${workTitle}' 작품과 유사한 이미지가 ${domain}에서 새로 탐지되었습니다. 탐지 결과를 검토해 주세요.`,
      createdAt: now,
      dedupeKey: detectionCreatedDedupeKey(detectionId, recipientSubject),
      deliveries,
      detectionId,
      id: notificationId,
      occurredAt: timestamp(command.occurredAt, "탐지 발생 시각"),
      recipientSubject,
      title: "새 이미지 탐지 결과",
      type: "detection_created",
      workId,
      workspaceId,
    });
  }

  static restore(snapshot: NotificationSnapshot): Notification {
    return new Notification(structuredClone(snapshot));
  }

  markRead(at: Date): boolean {
    if (this.state.readAt) return false;
    const readAt = at.toISOString();
    if (readAt < this.state.createdAt) {
      throw new DomainValidationError(
        "읽음 시각은 알림 생성 시각보다 빠를 수 없습니다.",
      );
    }
    this.state.readAt = readAt;
    return true;
  }

  snapshot(): NotificationSnapshot {
    return structuredClone(this.state);
  }
}

export function defaultNotificationPreference(
  workspaceId: string,
  subject: string,
): NotificationPreferenceResponse {
  return {
    detectionCreatedEmail: false,
    detectionCreatedInApp: true,
    licenseExpiryEmail: false,
    licenseExpiryInApp: true,
    licenseExpiryLeadDays: DEFAULT_LICENSE_EXPIRY_LEAD_DAYS,
    subject: required(subject, "알림 설정 주체", 500),
    workspaceId: required(workspaceId, "작업공간 식별자", 200),
  };
}

export function updateNotificationPreference(
  current: NotificationPreferenceResponse,
  input: UpdateNotificationPreferenceRequest,
  at: Date,
  createdAt?: string,
): NotificationPreferenceSnapshot {
  const email =
    input.email === undefined
      ? current.email
      : normalizeEmail(input.email ?? undefined);
  const licenseExpiryEmail =
    input.licenseExpiryEmail ?? current.licenseExpiryEmail;
  const detectionCreatedEmail =
    input.detectionCreatedEmail ?? current.detectionCreatedEmail;
  if ((licenseExpiryEmail || detectionCreatedEmail) && !email) {
    throw new DomainValidationError(
      "이메일 알림을 사용하려면 수신 이메일이 필요합니다.",
    );
  }
  const leadDays =
    input.licenseExpiryLeadDays ?? current.licenseExpiryLeadDays;
  if (!Number.isSafeInteger(leadDays) || leadDays < 1 || leadDays > 90) {
    throw new DomainValidationError(
      "라이선스 만료 알림 시점은 1~90일 정수여야 합니다.",
    );
  }
  const now = at.toISOString();
  return {
    createdAt: createdAt ?? now,
    detectionCreatedEmail,
    detectionCreatedInApp:
      input.detectionCreatedInApp ?? current.detectionCreatedInApp,
    licenseExpiryEmail,
    licenseExpiryInApp:
      input.licenseExpiryInApp ?? current.licenseExpiryInApp,
    licenseExpiryLeadDays: leadDays,
    subject: current.subject,
    updatedAt: now,
    workspaceId: current.workspaceId,
    ...(email ? { email } : {}),
  };
}

export function presentNotificationPreference(
  snapshot: NotificationPreferenceSnapshot,
): NotificationPreferenceResponse {
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...response } =
    structuredClone(snapshot);
  return response;
}

export function licenseExpirationDedupeKey(
  licenseId: string,
  revisionNumber: number,
  validUntil: string,
): string {
  if (!Number.isSafeInteger(revisionNumber) || revisionNumber < 1) {
    throw new DomainValidationError("라이선스 리비전이 올바르지 않습니다.");
  }
  return `license-expiry:${required(licenseId, "라이선스 식별자", 200)}:r${revisionNumber}:${timestamp(validUntil, "라이선스 종료 시각")}`;
}

export function detectionCreatedDedupeKey(
  detectionId: string,
  recipientSubject: string,
): string {
  return `detection-created:${required(detectionId, "탐지 식별자", 200)}:${required(recipientSubject, "알림 수신 주체", 500)}`;
}

function normalizeEmail(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (
    normalized.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)
  ) {
    throw new DomainValidationError("알림 수신 이메일이 올바르지 않습니다.");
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

function timestamp(value: string, field: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return parsed.toISOString();
}
