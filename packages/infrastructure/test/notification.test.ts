import { describe, expect, it, vi } from "vitest";
import {
  InMemoryLicenseRepository,
  InMemoryNotificationRepository,
} from "../src/index.js";

import {
  DomainValidationError,
  DetectionNotificationService,
  LicenseExpirationNotificationSchedulerService,
  NotificationEmailDeliveryService,
  NotificationService,
} from "@artist-guild/domain";

describe("license expiration notifications", () => {
  it("applies safe defaults, deduplicates due alerts, and isolates recipients", async () => {
    let now = new Date("2026-08-01T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `notification-id-${++sequence}` },
    };
    const repository = new InMemoryNotificationRepository();
    const notifications = new NotificationService(
      repository,
      dependencies,
      new InMemoryLicenseRepository(),
    );

    await expect(
      notifications.getPreference("workspace-1", "artist-1"),
    ).resolves.toEqual({
      detectionCreatedEmail: false,
      detectionCreatedInApp: true,
      licenseExpiryEmail: false,
      licenseExpiryInApp: true,
      licenseExpiryLeadDays: 14,
      subject: "artist-1",
      workspaceId: "workspace-1",
    });
    await expect(
      notifications.updatePreference("workspace-1", "artist-1", {
        licenseExpiryEmail: true,
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    const preference = await notifications.updatePreference(
      "workspace-1",
      "artist-1",
      {
        email: " Artist@Example.com ",
        licenseExpiryEmail: true,
        licenseExpiryLeadDays: 30,
      },
    );
    repository.seedDueLicenseExpiration({
      buyerName: "구매자",
      licenseId: "license-1",
      licenseRevisionNumber: 1,
      preference,
      recipientSubject: "artist-1",
      validUntil: "2026-08-20T00:00:00.000Z",
      workTitle: "여름 작품",
      workspaceId: "workspace-1",
    });
    const scheduler = new LicenseExpirationNotificationSchedulerService(
      repository,
      dependencies,
    );

    await expect(scheduler.tick()).resolves.toEqual({
      candidates: 1,
      created: 1,
      failed: 0,
      skipped: 0,
      timestamp: "2026-08-01T00:00:00.000Z",
    });
    await expect(scheduler.tick()).resolves.toMatchObject({
      candidates: 0,
      created: 0,
    });
    const listed = await notifications.list(
      "workspace-1",
      "artist-1",
    );
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      deliveries: [
        expect.objectContaining({ channel: "email", status: "pending" }),
        expect.objectContaining({ channel: "in_app", status: "sent" }),
      ],
      licenseId: "license-1",
      recipientSubject: "artist-1",
      title: "라이선스 만료 예정",
    });
    await expect(
      notifications.list("workspace-1", "artist-2"),
    ).resolves.toEqual([]);

    now = new Date("2026-08-01T01:00:00.000Z");
    const [read, concurrentRead] = await Promise.all([
      notifications.markRead(
        "workspace-1",
        listed[0]!.id,
        "artist-1",
      ),
      notifications.markRead(
        "workspace-1",
        listed[0]!.id,
        "artist-1",
      ),
    ]);
    expect(read.readAt).toBe("2026-08-01T01:00:00.000Z");
    expect(concurrentRead.readAt).toBe(read.readAt);
    await expect(
      notifications.markRead(
        "workspace-1",
        listed[0]!.id,
        "artist-1",
      ),
    ).resolves.toEqual(read);
  });

  it("creates one idempotent new-detection alert per enabled workspace member", async () => {
    let sequence = 0;
    const dependencies = {
      clock: { now: () => new Date("2026-08-20T01:00:00.000Z") },
      ids: { next: () => `detection-notification-${++sequence}` },
    };
    const repository = new InMemoryNotificationRepository();
    const notificationService = new NotificationService(
      repository,
      dependencies,
      new InMemoryLicenseRepository(),
    );
    await notificationService.updatePreference("workspace-1", "editor-1", {
      detectionCreatedEmail: true,
      detectionCreatedInApp: false,
      email: "EDITOR@EXAMPLE.COM",
    });
    await notificationService.updatePreference("workspace-1", "viewer-1", {
      detectionCreatedEmail: false,
      detectionCreatedInApp: false,
    });
    const service = new DetectionNotificationService(
      repository,
      {
        findById: async () => ({
          createdAt: "2026-08-20T00:00:00.000Z",
          detectedAt: "2026-08-20T00:00:00.000Z",
          domain: "copies.example",
          firstSeenAt: "2026-08-20T00:00:00.000Z",
          id: "detection-1",
          lastSeenAt: "2026-08-20T00:00:00.000Z",
          matchType: "similar",
          occurrenceCount: 1,
          provider: "provider-1",
          reviewStatus: "pending",
          sourceUrl: "https://copies.example/private/source?id=secret",
          updatedAt: "2026-08-20T00:00:00.000Z",
          workId: "work-1",
          workspaceId: "workspace-1",
        }),
      },
      {
        findById: async () => ({
          createdAt: "2026-08-01T00:00:00.000Z",
          createdBySubject: "owner-1",
          currentRevisionNumber: 1,
          id: "work-1",
          publicationUrls: [],
          revisions: [],
          status: "active",
          title: "대표 작품",
          updatedAt: "2026-08-01T00:00:00.000Z",
          workspaceId: "workspace-1",
        }),
      },
      {
        listMemberships: async () =>
          ["owner-1", "editor-1", "viewer-1"].map((subject, index) => ({
            createdAt: `2026-08-01T00:00:0${index}.000Z`,
            role: index === 0 ? ("owner" as const) : ("editor" as const),
            subject,
            updatedAt: `2026-08-01T00:00:0${index}.000Z`,
            workspaceId: "workspace-1",
          })),
      },
      dependencies,
    );

    await expect(service.notify("workspace-1", "detection-1")).resolves.toEqual({
      created: 2,
      recipients: 3,
      skipped: 1,
    });
    await expect(service.notify("workspace-1", "detection-1")).resolves.toEqual({
      created: 0,
      recipients: 3,
      skipped: 3,
    });
    const [ownerAlert] = await notificationService.list(
      "workspace-1",
      "owner-1",
    );
    const [editorAlert] = await notificationService.list(
      "workspace-1",
      "editor-1",
    );
    expect(ownerAlert).toMatchObject({
      detectionId: "detection-1",
      deliveries: [expect.objectContaining({ channel: "in_app" })],
      type: "detection_created",
      workId: "work-1",
    });
    expect(ownerAlert?.body).not.toContain("private/source");
    expect(editorAlert?.deliveries).toEqual([
      expect.objectContaining({
        channel: "email",
        recipientAddress: "editor@example.com",
      }),
    ]);
    await expect(
      notificationService.list("workspace-1", "viewer-1"),
    ).resolves.toEqual([]);
  });

  it("leases email delivery and retries a failed provider call", async () => {
    let now = new Date("2026-08-01T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `delivery-id-${++sequence}` },
    };
    const repository = new InMemoryNotificationRepository();
    repository.seedDueLicenseExpiration({
      buyerName: "구매자",
      licenseId: "license-2",
      licenseRevisionNumber: 1,
      preference: {
        email: "artist@example.com",
        licenseExpiryEmail: true,
        licenseExpiryInApp: false,
        licenseExpiryLeadDays: 14,
        subject: "artist-1",
        workspaceId: "workspace-1",
      },
      recipientSubject: "artist-1",
      validUntil: "2026-08-10T00:00:00.000Z",
      workTitle: "이메일 작품",
      workspaceId: "workspace-1",
    });
    await new LicenseExpirationNotificationSchedulerService(
      repository,
      dependencies,
    ).tick();
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValueOnce({
        providerMessageId: "provider-message-1",
        sentAt: "2026-08-01T00:01:01.000Z",
      });
    const delivery = new NotificationEmailDeliveryService(
      repository,
      { providerId: "test-provider", send },
      dependencies,
      { retryBaseDelayMs: 60_000, workerId: "worker-1" },
    );

    await expect(delivery.dispatchBatch()).resolves.toEqual({
      claimed: 1,
      failed: 1,
      sent: 0,
    });
    await expect(delivery.dispatchBatch()).resolves.toEqual({
      claimed: 0,
      failed: 0,
      sent: 0,
    });
    now = new Date("2026-08-01T00:01:01.000Z");
    await expect(delivery.dispatchBatch()).resolves.toEqual({
      claimed: 1,
      failed: 0,
      sent: 1,
    });
    const [notification] = await new NotificationService(
      repository,
      dependencies,
      new InMemoryLicenseRepository(),
    ).list("workspace-1", "artist-1");
    expect(notification?.deliveries[0]).toMatchObject({
      attempts: 2,
      provider: "test-provider",
      providerMessageId: "provider-message-1",
      status: "sent",
    });
    expect(send).toHaveBeenCalledTimes(2);
  });
});
