import { describe, expect, it, vi } from "vitest";
import {
  InMemoryLicenseRepository,
  InMemoryNotificationRepository,
} from "../src/index.js";

import {
  DomainValidationError,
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
