import type { LicenseTerms } from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  DomainValidationError,
  LicenseTemplate,
} from "../src/index.js";

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: true,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "1000000",
  creditRequired: true,
  currency: "krw",
  exclusive: false,
  media: [" 웹 "],
  paymentStatus: "paid",
  territories: ["KR"],
  usageType: "commercial",
};

describe("LicenseTemplate", () => {
  it("preserves normalized append-only revisions", () => {
    let now = new Date("2026-08-01T00:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => "template-1" },
    };
    const template = LicenseTemplate.create(
      {
        createdBySubject: "artist-1",
        defaultValidityDays: 30,
        domains: [
          { domain: "Portfolio.Example.", includeSubdomains: true },
        ],
        name: " 웹 기본 ",
        terms,
        workspaceId: "workspace-1",
      },
      dependencies,
    );
    now = new Date("2026-08-02T00:00:00.000Z");
    expect(
      template.revise(
        { defaultValidityDays: 45, description: " 캠페인 " },
        "editor-1",
        dependencies,
      ),
    ).toBe(true);
    expect(
      template.revise(
        { defaultValidityDays: 45, description: "캠페인" },
        "editor-1",
        dependencies,
      ),
    ).toBe(false);
    expect(template.snapshot()).toMatchObject({
      createdBySubject: "artist-1",
      currentRevisionNumber: 2,
      defaultValidityDays: 45,
      description: "캠페인",
      domains: [
        { domain: "portfolio.example", includeSubdomains: true },
      ],
      name: "웹 기본",
      revisions: [
        expect.objectContaining({
          changedBySubject: "artist-1",
          revisionNumber: 1,
        }),
        expect.objectContaining({
          changedBySubject: "editor-1",
          revisionNumber: 2,
        }),
      ],
      terms: { currency: "KRW", media: ["웹"] },
    });
  });

  it("rejects unsafe validity defaults", () => {
    expect(() =>
      LicenseTemplate.create(
        {
          createdBySubject: "artist-1",
          defaultValidityDays: 0,
          name: "잘못된 템플릿",
          terms,
          workspaceId: "workspace-1",
        },
        {
          clock: { now: () => new Date("2026-08-01T00:00:00.000Z") },
          ids: { next: () => "template-1" },
        },
      ),
    ).toThrow(DomainValidationError);
  });
});
