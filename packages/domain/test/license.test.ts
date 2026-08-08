import type { LicenseTerms } from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  DomainValidationError,
  License,
  presentLicense,
} from "../src/index.js";

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: true,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "150000000",
  creditRequired: true,
  creditText: "Artist Guild / 봄의 초상",
  currency: "krw",
  exclusive: false,
  media: ["웹", "SNS"],
  paymentStatus: "paid",
  quantityLimit: 1_000,
  territories: ["KR"],
  usageType: "commercial",
};

describe("License", () => {
  it("normalizes structured terms and follows the issue/accept lifecycle", () => {
    let now = new Date("2026-08-01T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `license-${++sequence}` },
    };
    const license = License.create(
      {
        buyerEmail: "  BUYER@EXAMPLE.COM ",
        buyerName: "  예시 구매자  ",
        createdBySubject: "artist-1",
        domains: [
          {
            domain: "CDN.Example.COM.",
            includeSubdomains: true,
          },
        ],
        terms,
        validFrom: "2026-08-02T00:00:00+00:00",
        validUntil: "2026-09-01T00:00:00+00:00",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    expect(presentLicense(license.snapshot(), now)).toMatchObject({
      buyerEmail: "buyer@example.com",
      buyerName: "예시 구매자",
      domains: [
        {
          domain: "cdn.example.com",
          includeSubdomains: true,
        },
      ],
      effectivityStatus: "inactive",
      renewalRootLicenseId: "license-1",
      revisionNumber: 1,
      status: "draft",
      terms: {
        amountMicros: "150000000",
        currency: "KRW",
      },
    });

    license.changeStatus(
      { changedBySubject: "artist-1", status: "issued" },
      dependencies,
    );
    license.changeStatus(
      { changedBySubject: "buyer-1", status: "accepted" },
      dependencies,
    );
    expect(presentLicense(license.snapshot(), now).effectivityStatus).toBe(
      "scheduled",
    );

    now = new Date("2026-08-03T00:00:00.000Z");
    expect(presentLicense(license.snapshot(), now).effectivityStatus).toBe(
      "active",
    );

    now = new Date("2026-09-01T00:00:00.000Z");
    expect(presentLicense(license.snapshot(), now).effectivityStatus).toBe(
      "expired",
    );
    expect(() =>
      license.changeStatus(
        { changedBySubject: "artist-1", status: "issued" },
        dependencies,
      ),
    ).toThrow(DomainConflictError);
  });

  it("rejects invalid periods, amounts, and domain wildcards", () => {
    const dependencies = {
      clock: { now: () => new Date("2026-08-01T00:00:00.000Z") },
      ids: { next: () => "license-1" },
    };
    const create = (overrides: Record<string, unknown>) =>
      License.create(
        {
          buyerName: "구매자",
          createdBySubject: "artist-1",
          terms,
          validFrom: "2026-08-02T00:00:00.000Z",
          validUntil: "2026-09-01T00:00:00.000Z",
          workId: "work-1",
          workspaceId: "workspace-1",
          ...overrides,
        },
        dependencies,
      );

    expect(() =>
      create({ validUntil: "2026-08-01T00:00:00.000Z" }),
    ).toThrow(DomainValidationError);
    expect(() =>
      create({ terms: { ...terms, amountMicros: "12.5" } }),
    ).toThrow(DomainValidationError);
    expect(() =>
      create({
        domains: [
          { domain: "*.example.com", includeSubdomains: false },
        ],
      }),
    ).toThrow(DomainValidationError);
    expect(() => create({ revisionNumber: 2 })).toThrow(
      DomainValidationError,
    );
    expect(() =>
      create({ renewedFromLicenseId: "license-previous" }),
    ).toThrow(DomainValidationError);
  });

  it("creates a distinct renewal revision linked to an immutable root", () => {
    let sequence = 0;
    const dependencies = {
      clock: { now: () => new Date("2026-08-01T00:00:00.000Z") },
      ids: { next: () => `license-${++sequence}` },
    };
    const root = License.create(
      {
        buyerName: "구매자",
        createdBySubject: "artist-1",
        terms,
        validFrom: "2026-08-02T00:00:00.000Z",
        validUntil: "2026-09-01T00:00:00.000Z",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    ).snapshot();
    const renewal = License.create(
      {
        buyerName: "구매자",
        createdBySubject: "artist-1",
        renewedFromLicenseId: root.id,
        renewalRootLicenseId: root.id,
        revisionNumber: 2,
        terms,
        validFrom: "2026-09-01T00:00:00.000Z",
        validUntil: "2026-10-01T00:00:00.000Z",
        workId: root.workId,
        workspaceId: root.workspaceId,
      },
      dependencies,
    ).snapshot();

    expect(renewal).toMatchObject({
      id: "license-2",
      renewedFromLicenseId: root.id,
      renewalRootLicenseId: root.id,
      revisionNumber: 2,
      status: "draft",
    });
  });
});
