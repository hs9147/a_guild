import type { LicenseTerms } from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  DomainValidationError,
  License,
  LicenseAcceptanceSession,
  presentLicense,
  presentLicenseAcceptanceSession,
} from "../src/index.js";

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: false,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "0",
  creditRequired: true,
  currency: "KRW",
  exclusive: false,
  media: ["웹"],
  paymentStatus: "waived",
  territories: ["KR"],
  usageType: "commercial",
};

describe("LicenseAcceptanceSession", () => {
  it("binds clickwrap evidence to an exact issued license snapshot", () => {
    let now = new Date("2026-08-08T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `acceptance-${++sequence}` },
    };
    const license = License.create(
      {
        buyerEmail: "buyer@example.com",
        buyerName: "구매자",
        createdBySubject: "artist-1",
        terms,
        validFrom: "2026-08-01T00:00:00.000Z",
        validUntil: "2027-08-01T00:00:00.000Z",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    );
    license.changeStatus(
      { changedBySubject: "artist-1", status: "issued" },
      dependencies,
    );
    const licenseSnapshot = presentLicense(license.snapshot(), now);
    const session = LicenseAcceptanceSession.create(
      {
        buyerEmail: " BUYER@example.com ",
        createdBySubject: "artist-1",
        expiresAt: "2026-08-09T00:00:00.000Z",
        licenseId: licenseSnapshot.id,
        licenseRevisionNumber: licenseSnapshot.revisionNumber,
        licenseSnapshot,
        licenseSnapshotSha256: "a".repeat(64),
        tokenHash: "b".repeat(64),
        workTitle: "작품",
        workspaceId: licenseSnapshot.workspaceId,
      },
      dependencies,
    );

    now = new Date("2026-08-08T01:00:00.000Z");
    session.accept({
      acceptanceEvidenceSha256: "c".repeat(64),
      acceptedAt: now.toISOString(),
      acceptedByEmail: "buyer@example.com",
      acceptedByName: "구매자",
      clientIp: "127.0.0.1",
      userAgent: "test-agent",
    });
    const snapshot = session.snapshot();
    const presented = presentLicenseAcceptanceSession(snapshot, now);

    expect(snapshot).toMatchObject({
      acceptanceEvidenceSha256: "c".repeat(64),
      acceptedAt: now.toISOString(),
      acceptedByEmail: "buyer@example.com",
      acceptedByName: "구매자",
      licenseRevisionNumber: 1,
      signatureMethod: "clickwrap",
      status: "accepted",
    });
    expect(snapshot.consentText).toContain("라이선스를 수락합니다");
    expect(snapshot.licenseSnapshot).toMatchObject({
      id: licenseSnapshot.id,
      status: "issued",
    });
    expect(snapshot.licenseSnapshot).not.toHaveProperty("createdBySubject");
    expect(snapshot.licenseSnapshot).not.toHaveProperty("issuedBySubject");
    expect(presented).not.toHaveProperty("licenseSnapshot");
    expect(presented).not.toHaveProperty("tokenHash");
    expect(presented).not.toHaveProperty("workTitle");
  });

  it("rejects mismatched buyers, expired consent, and non-issued snapshots", () => {
    const dependencies = {
      clock: { now: () => new Date("2026-08-08T00:00:00.000Z") },
      ids: { next: () => "acceptance-1" },
    };
    const license = License.create(
      {
        buyerEmail: "buyer@example.com",
        buyerName: "구매자",
        createdBySubject: "artist-1",
        terms,
        validFrom: "2026-08-01T00:00:00.000Z",
        validUntil: "2027-08-01T00:00:00.000Z",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    );
    const draft = presentLicense(license.snapshot(), dependencies.clock.now());
    const create = (snapshot = { ...draft, status: "issued" as const }) =>
      LicenseAcceptanceSession.create(
        {
          buyerEmail: "buyer@example.com",
          createdBySubject: "artist-1",
          expiresAt: "2026-08-08T01:00:00.000Z",
          licenseId: snapshot.id,
          licenseRevisionNumber: snapshot.revisionNumber,
          licenseSnapshot: snapshot,
          licenseSnapshotSha256: "a".repeat(64),
          tokenHash: "b".repeat(64),
          workTitle: "작품",
          workspaceId: snapshot.workspaceId,
        },
        dependencies,
      );

    expect(() => create(draft)).toThrow(DomainValidationError);
    const session = create();
    expect(() =>
      session.accept({
        acceptanceEvidenceSha256: "c".repeat(64),
        acceptedAt: "2026-08-08T00:30:00.000Z",
        acceptedByEmail: "other@example.com",
        acceptedByName: "다른 사람",
        clientIp: "127.0.0.1",
        userAgent: "test-agent",
      }),
    ).toThrow(DomainValidationError);
    expect(() =>
      session.accept({
        acceptanceEvidenceSha256: "c".repeat(64),
        acceptedAt: "2026-08-08T01:00:00.000Z",
        acceptedByEmail: "buyer@example.com",
        acceptedByName: "구매자",
        clientIp: "127.0.0.1",
        userAgent: "test-agent",
      }),
    ).toThrow(DomainConflictError);
    expect(
      presentLicenseAcceptanceSession(
        session.snapshot(),
        new Date("2026-08-08T02:00:00.000Z"),
      ).status,
    ).toBe("expired");
  });
});
