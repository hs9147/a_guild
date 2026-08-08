import type { LicenseTerms } from "@artist-guild/contracts";
import {
  LicenseDetectionReclassificationService,
  LicenseService,
  MonitoringService,
  WorkService,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryDetectionRepository,
  InMemoryLicenseRepository,
  InMemoryWorkRepository,
} from "../src/index.js";

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: false,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "1000000",
  creditRequired: true,
  currency: "KRW",
  exclusive: false,
  media: ["웹"],
  paymentStatus: "paid",
  territories: ["KR"],
  usageType: "commercial",
};

describe("license detection reclassification", () => {
  it("authorizes only pending matches observed during an accepted contract period", async () => {
    let now = new Date("2026-07-01T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `license-reclassify-${++sequence}` },
    };
    const workRepository = new InMemoryWorkRepository();
    const licenseRepository = new InMemoryLicenseRepository();
    const detectionRepository = new InMemoryDetectionRepository();
    const works = new WorkService(workRepository, dependencies);
    const licenses = new LicenseService(
      licenseRepository,
      workRepository,
      dependencies,
    );
    const monitoring = new MonitoringService(
      workRepository,
      detectionRepository,
      dependencies,
    );
    const reclassification = new LicenseDetectionReclassificationService(
      licenseRepository,
      detectionRepository,
      dependencies,
    );
    const work = await works.create({
      title: "라이선스 소급 판정 작품",
      workspaceId: "workspace-license-reclassify",
    });
    await works.changeStatus(work.workspaceId, work.id, "active");
    const license = await licenses.create({
      buyerName: "소급 판정 구매자",
      createdBySubject: "artist-1",
      domains: [
        { domain: "licensed.example", includeSubdomains: true },
      ],
      terms,
      validFrom: "2026-07-01T00:00:00.000Z",
      validUntil: "2026-08-01T00:00:00.000Z",
      workId: work.id,
      workspaceId: work.workspaceId,
    });
    await licenses.changeStatus(
      work.workspaceId,
      license.id,
      { status: "issued" },
      "artist-1",
    );
    await licenses.changeStatus(
      work.workspaceId,
      license.id,
      { status: "accepted" },
      "buyer-1",
    );
    now = new Date("2026-07-15T00:00:00.000Z");
    await licenses.changeStatus(
      work.workspaceId,
      license.id,
      { note: "중도 해지", status: "revoked" },
      "artist-1",
    );
    const eligible = await monitoring.record({
      detectedAt: "2026-07-10T00:00:00.000Z",
      matchType: "exact",
      provider: "retro-provider",
      sourceUrl: "https://cdn.licensed.example/eligible",
      workId: work.id,
      workspaceId: work.workspaceId,
    });
    const afterRevocation = await monitoring.record({
      detectedAt: "2026-07-15T00:00:00.000Z",
      matchType: "exact",
      provider: "retro-provider",
      sourceUrl: "https://cdn.licensed.example/after-revocation",
      workId: work.id,
      workspaceId: work.workspaceId,
    });
    const otherDomain = await monitoring.record({
      detectedAt: "2026-07-10T00:00:00.000Z",
      matchType: "exact",
      provider: "retro-provider",
      sourceUrl: "https://unlicensed.example/other",
      workId: work.id,
      workspaceId: work.workspaceId,
    });

    await expect(
      reclassification.reclassify(work.workspaceId, license.id),
    ).resolves.toEqual({ authorized: 1, scanned: 1 });
    await expect(
      reclassification.reclassify(work.workspaceId, license.id),
    ).resolves.toEqual({ authorized: 0, scanned: 0 });
    await expect(
      detectionRepository.findById(work.workspaceId, eligible.id),
    ).resolves.toMatchObject({
      reviewNote: `라이선스 소급 판정: ${license.id} (licensed.example)`,
      reviewStatus: "authorized",
    });
    await expect(
      detectionRepository.findById(work.workspaceId, afterRevocation.id),
    ).resolves.toMatchObject({ reviewStatus: "pending" });
    await expect(
      detectionRepository.findById(work.workspaceId, otherDomain.id),
    ).resolves.toMatchObject({ reviewStatus: "pending" });
  });
});
