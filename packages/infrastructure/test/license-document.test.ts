import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { LicenseTerms } from "@artist-guild/contracts";
import {
  DomainConflictError,
  LicenseDocumentService,
  LicenseService,
  type LicenseDocumentRenderInput,
  type LicensePdfRenderer,
  WorkService,
} from "@artist-guild/domain";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import {
  InMemoryLicenseDocumentRepository,
  InMemoryLicenseRepository,
  InMemoryWorkRepository,
  PdfLibLicenseRenderer,
} from "../src/index.js";

const fontPath = await firstAvailable([
  "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
  "/usr/share/fonts/truetype/noto/NotoSansKR-Regular.ttf",
  "/usr/share/fonts/opentype/noto/NotoSansCJKkr-Regular.otf",
]);

describe("license document infrastructure", () => {
  it("creates one immutable document per license revision and verifies rerendering", async () => {
    const fixture = await setup(new JsonLicenseRenderer());
    const document = await fixture.documents.create(
      fixture.workspaceId,
      fixture.licenseId,
      "artist-1",
    );
    const duplicate = await fixture.documents.create(
      fixture.workspaceId,
      fixture.licenseId,
      "artist-2",
    );
    const bytes = await fixture.documents.renderPdf(
      fixture.workspaceId,
      document.id,
      "auditor-1",
    );

    expect(duplicate).toEqual(document);
    expect(new TextDecoder().decode(bytes)).toContain(document.id);
    expect(document).toMatchObject({
      createdBySubject: "artist-1",
      licenseId: fixture.licenseId,
      licenseRevisionNumber: 1,
      licenseSnapshot: { status: "issued" },
      rendererVersion: "json-license-v1",
    });

    const changedRenderer = new JsonLicenseRenderer("changed");
    const changedService = new LicenseDocumentService(
      fixture.licenses,
      fixture.works,
      fixture.documentRepository,
      changedRenderer,
      fixture.dependencies,
    );
    await expect(
      changedService.renderPdf(
        fixture.workspaceId,
        document.id,
        "auditor-1",
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);
  });

  it("rejects a draft license document", async () => {
    const fixture = await setup(new JsonLicenseRenderer(), false);
    await expect(
      fixture.documents.create(
        fixture.workspaceId,
        fixture.licenseId,
        "artist-1",
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);
  });

  it.runIf(Boolean(fontPath))(
    "renders a metadata-bearing PDF with an embedded Korean font",
    async () => {
      const fixture = await setup(
        new PdfLibLicenseRenderer({
          fontPath,
          rendererVersion: "license-pdf-test-v1",
        }),
      );
      const document = await fixture.documents.create(
        fixture.workspaceId,
        fixture.licenseId,
        "artist-1",
      );
      const bytes = await fixture.documents.renderPdf(
        fixture.workspaceId,
        document.id,
        "auditor-1",
      );
      const pdf = await PDFDocument.load(bytes);
      const qaOutput = process.env.LICENSE_PDF_QA_OUTPUT?.trim();
      if (qaOutput) {
        await mkdir(dirname(qaOutput), { recursive: true });
        await writeFile(qaOutput, bytes);
      }

      expect(new TextDecoder().decode(bytes.slice(0, 8))).toContain("%PDF-");
      expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
      expect(pdf.getTitle()).toBe(
        `Artist Guild License ${fixture.licenseId}`,
      );
      expect(pdf.getCreator()).toBe("license-pdf-test-v1");
    },
  );
});

class JsonLicenseRenderer implements LicensePdfRenderer {
  readonly rendererVersion = "json-license-v1";

  constructor(private readonly suffix = "") {}

  async render(input: LicenseDocumentRenderInput): Promise<Uint8Array> {
    return new TextEncoder().encode(`${JSON.stringify(input)}${this.suffix}`);
  }
}

async function setup(renderer: LicensePdfRenderer, issue = true) {
  const workspaceId = "workspace-license-document";
  let sequence = 0;
  const dependencies = {
    clock: { now: () => new Date("2026-08-01T00:00:00.000Z") },
    ids: { next: () => `license-document-${++sequence}` },
  };
  const works = new InMemoryWorkRepository();
  const licenses = new InMemoryLicenseRepository();
  const documentRepository = new InMemoryLicenseDocumentRepository();
  const workService = new WorkService(works, dependencies);
  const licenseService = new LicenseService(licenses, works, dependencies);
  const work = await workService.create({
    title: "한여름의 초상",
    workspaceId,
  });
  const license = await licenseService.create({
    buyerEmail: "buyer@example.com",
    buyerName: "예시 구매자",
    createdBySubject: "artist-1",
    domains: [
      { domain: "licensed.example", includeSubdomains: true },
    ],
    terms,
    validFrom: "2026-08-01T00:00:00.000Z",
    validUntil: "2026-09-01T00:00:00.000Z",
    workId: work.id,
    workspaceId,
  });
  if (issue) {
    await licenseService.changeStatus(
      workspaceId,
      license.id,
      { status: "issued" },
      "artist-1",
    );
  }
  return {
    dependencies,
    documentRepository,
    documents: new LicenseDocumentService(
      licenses,
      works,
      documentRepository,
      renderer,
      dependencies,
    ),
    licenseId: license.id,
    licenses,
    works,
    workspaceId,
  };
}

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: true,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "150000000",
  creditRequired: true,
  creditText: "Artist Guild / 한여름의 초상",
  currency: "KRW",
  exclusive: false,
  impressionLimit: 100_000,
  media: ["웹", "SNS", "디지털 광고"],
  paymentStatus: "paid",
  quantityLimit: 1_000,
  territories: ["KR", "JP"],
  usageType: "commercial",
};

async function firstAvailable(paths: string[]): Promise<string | undefined> {
  for (const path of paths) {
    try {
      await access(path);
      return path;
    } catch {
      // 다음 후보를 확인한다.
    }
  }
  return undefined;
}
