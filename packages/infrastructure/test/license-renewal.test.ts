import type { LicenseTerms } from "@artist-guild/contracts";
import {
  DomainConflictError,
  DomainValidationError,
  LicenseService,
  Notification,
  NotificationService,
  WorkService,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryLicenseRepository,
  InMemoryNotificationRepository,
  InMemoryWorkRepository,
} from "../src/index.js";

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: true,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "150000000",
  creditRequired: true,
  currency: "KRW",
  exclusive: false,
  media: ["웹"],
  paymentStatus: "paid",
  territories: ["KR"],
  usageType: "commercial",
};

describe("license renewal workflow", () => {
  it("creates a non-overlapping draft revision while preserving the accepted contract", async () => {
    let sequence = 0;
    const dependencies = {
      clock: { now: () => new Date("2026-08-08T00:00:00.000Z") },
      ids: { next: () => `renewal-${++sequence}` },
    };
    const licenseRepository = new InMemoryLicenseRepository();
    const workRepository = new InMemoryWorkRepository();
    const works = new WorkService(workRepository, dependencies);
    const licenses = new LicenseService(
      licenseRepository,
      workRepository,
      dependencies,
    );
    const work = await works.create({
      title: "갱신 검증 작품",
      workspaceId: "workspace-renewal",
    });
    const root = await licenses.create({
      buyerEmail: "buyer@example.com",
      buyerName: "최초 구매자",
      createdBySubject: "artist-1",
      domains: [{ domain: "licensed.example", includeSubdomains: true }],
      externalReference: "contract-1",
      terms,
      validFrom: "2026-08-01T00:00:00.000Z",
      validUntil: "2026-09-01T00:00:00.000Z",
      workId: work.id,
      workspaceId: work.workspaceId,
    });
    await licenses.changeStatus(
      work.workspaceId,
      root.id,
      { status: "issued" },
      "artist-1",
    );
    await licenses.changeStatus(
      work.workspaceId,
      root.id,
      { status: "accepted" },
      "buyer-1",
    );
    const notificationRepository = new InMemoryNotificationRepository();
    const notificationService = new NotificationService(
      notificationRepository,
      dependencies,
      licenseRepository,
    );
    await notificationRepository.create(
      Notification.createLicenseExpiration(
        {
          buyerName: root.buyerName,
          licenseId: root.id,
          licenseRevisionNumber: root.revisionNumber,
          preference: {
            licenseExpiryEmail: false,
            licenseExpiryInApp: true,
            licenseExpiryLeadDays: 30,
            subject: "artist-1",
            workspaceId: work.workspaceId,
          },
          recipientSubject: "artist-1",
          validUntil: root.validUntil,
          workTitle: work.title,
          workspaceId: work.workspaceId,
        },
        dependencies,
      ),
    );
    expect(
      (await notificationService.list(work.workspaceId, "artist-1"))[0],
    ).not.toHaveProperty("resolution");

    const renewal = await licenses.renew({
      buyerEmail: null,
      buyerName: "갱신 구매자",
      createdBySubject: "artist-2",
      externalReference: null,
      licenseId: root.id,
      workspaceId: work.workspaceId,
    });
    const preservedRoot = await licenses.get(work.workspaceId, root.id);
    const chain = await licenses.listRenewalChain(
      work.workspaceId,
      renewal.id,
    );

    expect(preservedRoot).toMatchObject({
      id: root.id,
      renewalRootLicenseId: root.id,
      revisionNumber: 1,
      status: "accepted",
    });
    expect(renewal).toMatchObject({
      buyerName: "갱신 구매자",
      domains: root.domains,
      renewedFromLicenseId: root.id,
      renewalRootLicenseId: root.id,
      revisionNumber: 2,
      status: "draft",
      terms: root.terms,
      validFrom: root.validUntil,
      validUntil: "2026-10-02T00:00:00.000Z",
    });
    expect(renewal).not.toHaveProperty("buyerEmail");
    expect(renewal).not.toHaveProperty("externalReference");
    expect(chain.map((item) => item.id)).toEqual([root.id, renewal.id]);

    await expect(
      licenses.renew({
        createdBySubject: "artist-2",
        licenseId: root.id,
        workspaceId: work.workspaceId,
      }),
    ).rejects.toBeInstanceOf(DomainConflictError);
    await expect(
      licenses.renew({
        createdBySubject: "artist-2",
        licenseId: renewal.id,
        workspaceId: work.workspaceId,
      }),
    ).rejects.toBeInstanceOf(DomainConflictError);

    await licenses.changeStatus(
      work.workspaceId,
      renewal.id,
      { status: "issued" },
      "artist-2",
    );
    await licenses.changeStatus(
      work.workspaceId,
      renewal.id,
      { status: "accepted" },
      "buyer-2",
    );
    expect(
      (await notificationService.list(work.workspaceId, "artist-1"))[0],
    ).toMatchObject({
      resolution: {
        at: "2026-08-08T00:00:00.000Z",
        licenseId: renewal.id,
        type: "license_renewed",
      },
    });
    await expect(
      licenses.renew({
        createdBySubject: "artist-3",
        licenseId: renewal.id,
        validFrom: "2026-09-15T00:00:00.000Z",
        workspaceId: work.workspaceId,
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});
