import { createHash } from "node:crypto";

import {
  CaseEvidenceAttachmentService,
  CaseEvidenceFormatValidationService,
  CaseEvidenceMalwareScanService,
  CaseService,
  DomainConflictError,
  DomainForbiddenError,
  MonitoringService,
  WorkService,
  type MalwareScanner,
  type VaultFormatValidator,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryCaseEvidenceAttachmentRepository,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryVaultObjectStore,
  InMemoryWorkRepository,
} from "../src/index.js";

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

describe("case evidence attachments", () => {
  it("verifies actual bytes and publishes only an immutable, public-safe record", async () => {
    const fixture = await createFixture();
    const bytes = Uint8Array.from([...PNG_SIGNATURE, 1, 2, 3, 4]);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const created = await fixture.uploads.createUpload(
      fixture.workspaceId,
      fixture.caseId,
      "artist-1",
      {
        clientSha256: sha256,
        contentType: "image/png",
        fileName: "browser-evidence.png",
        note: "사용자가 제출한 화면 증거",
        sizeBytes: bytes.byteLength,
      },
    );

    expect(created.attachment).toMatchObject({
      origin: "user_submitted",
      status: "pending_upload",
      versionNumber: 1,
    });
    expect(created.attachment).not.toHaveProperty("uploadObjectKey");
    await fixture.uploads.putDevelopmentObject(
      fixture.workspaceId,
      created.attachment.id,
      bytes,
    );
    const quarantined = await fixture.uploads.completeUpload(
      fixture.workspaceId,
      created.attachment.id,
    );
    expect(quarantined).toMatchObject({
      actualSizeBytes: bytes.byteLength,
      detectedContentType: "image/png",
      sha256,
      status: "quarantined",
    });
    await expect(
      fixture.uploads.createDownload(
        fixture.workspaceId,
        created.attachment.id,
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);

    const verified = await fixture.malware.scan(
      fixture.workspaceId,
      created.attachment.id,
    );
    expect(verified).toMatchObject({
      malwareScanner: "test-scanner-v1",
      status: "verified",
    });
    const available = await fixture.formats.validate(
      fixture.workspaceId,
      created.attachment.id,
    );
    expect(available).toMatchObject({
      evidenceStoredAt: expect.any(String),
      formatValidator: "test-png-validator-v1",
      sha256,
      status: "available",
    });
    expect(available).not.toHaveProperty("evidenceObjectKey");
    expect(available).not.toHaveProperty("uploadObjectKey");

    const stored = await fixture.attachments.findById(
      fixture.workspaceId,
      created.attachment.id,
    );
    expect(stored?.evidenceObjectKey).toMatch(
      new RegExp(`/(${sha256})$`, "u"),
    );
    await expect(
      fixture.objects.inspectAndHash(stored!.evidenceObjectKey!),
    ).resolves.toMatchObject({ sha256, sizeBytes: bytes.byteLength });

    const download = await fixture.uploads.createDownload(
      fixture.workspaceId,
      created.attachment.id,
    );
    expect(download).toMatchObject({
      attachment: { id: created.attachment.id, status: "available" },
      target: {
        expiresAt: "2026-08-01T00:05:00.000Z",
        headers: {},
        method: "GET",
      },
    });
    expect(download.target).not.toHaveProperty("objectKey");
    const token = new URL(
      download.target.url,
      "http://localhost",
    ).searchParams.get("token");
    expect(token).toBeTruthy();
    const opened = await fixture.uploads.openDownload(
      fixture.workspaceId,
      created.attachment.id,
      token!,
    );
    expect(await collect(opened.body)).toEqual(Buffer.from(bytes));
    await expect(
      fixture.uploads.openDownload(
        fixture.workspaceId,
        created.attachment.id,
        "invalid-download-token",
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);

    fixture.setNow("2026-08-01T00:05:00.001Z");
    await expect(
      fixture.uploads.openDownload(
        fixture.workspaceId,
        created.attachment.id,
        token!,
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);

    await fixture.objects.putObject({
      body: Uint8Array.from([...PNG_SIGNATURE, 99]),
      contentType: "image/png",
      objectKey: stored!.evidenceObjectKey!,
    });
    await expect(
      fixture.uploads.createDownload(
        fixture.workspaceId,
        created.attachment.id,
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);

    const next = await fixture.uploads.createUpload(
      fixture.workspaceId,
      fixture.caseId,
      "artist-1",
      {
        clientSha256: sha256,
        contentType: "image/png",
        fileName: "browser-evidence-v2.png",
        sizeBytes: bytes.byteLength,
      },
    );
    expect(next.attachment.versionNumber).toBe(2);
  });

  it("rejects checksum mismatches and infected attachments before evidence storage", async () => {
    const fixture = await createFixture();
    const bytes = Uint8Array.from([...PNG_SIGNATURE, 9]);
    const wrongHash = "0".repeat(64);
    const mismatched = await fixture.uploads.createUpload(
      fixture.workspaceId,
      fixture.caseId,
      "artist-1",
      {
        clientSha256: wrongHash,
        contentType: "image/png",
        fileName: "wrong.png",
        sizeBytes: bytes.byteLength,
      },
    );
    await fixture.uploads.putDevelopmentObject(
      fixture.workspaceId,
      mismatched.attachment.id,
      bytes,
    );
    await expect(
      fixture.uploads.completeUpload(
        fixture.workspaceId,
        mismatched.attachment.id,
      ),
    ).resolves.toMatchObject({
      failureCode: "checksum_mismatch",
      status: "rejected",
    });

    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const infected = await fixture.uploads.createUpload(
      fixture.workspaceId,
      fixture.caseId,
      "artist-1",
      {
        clientSha256: sha256,
        contentType: "image/png",
        fileName: "infected.png",
        sizeBytes: bytes.byteLength,
      },
    );
    await fixture.uploads.putDevelopmentObject(
      fixture.workspaceId,
      infected.attachment.id,
      bytes,
    );
    await fixture.uploads.completeUpload(
      fixture.workspaceId,
      infected.attachment.id,
    );
    const infectedScanner: MalwareScanner = {
      scan: async () => ({
        scanner: "test-scanner-v1",
        threatName: "Eicar-Test-Signature",
        verdict: "infected",
      }),
    };
    const result = await new CaseEvidenceMalwareScanService(
      fixture.attachments,
      fixture.objects,
      infectedScanner,
      fixture.dependencies,
    ).scan(fixture.workspaceId, infected.attachment.id);
    expect(result).toMatchObject({
      failureCode: "malware_detected",
      malwareThreatName: "Eicar-Test-Signature",
      status: "rejected",
    });
    expect(
      (await fixture.attachments.findById(
        fixture.workspaceId,
        infected.attachment.id,
      ))?.evidenceObjectKey,
    ).toBeUndefined();
  });
});

async function createFixture() {
  let sequence = 0;
  let now = new Date("2026-08-01T00:00:00.000Z");
  const workspaceId = "workspace-attachment";
  const dependencies = {
    clock: { now: () => new Date(now) },
    ids: { next: () => `attachment-test-${++sequence}` },
  };
  const works = new InMemoryWorkRepository();
  const detections = new InMemoryDetectionRepository();
  const cases = new InMemoryCaseRepository();
  const attachments = new InMemoryCaseEvidenceAttachmentRepository();
  const objects = new InMemoryVaultObjectStore();
  const workService = new WorkService(works, dependencies);
  const work = await workService.create({
    title: "증거 첨부 검증 작품",
    workspaceId,
  });
  await workService.changeStatus(workspaceId, work.id, "active");
  const monitoring = new MonitoringService(
    works,
    detections,
    dependencies,
  );
  const detection = await monitoring.record({
    matchType: "exact",
    provider: "attachment-test-provider",
    sourceUrl: "https://public.example.org/copied",
    workId: work.id,
    workspaceId,
  });
  await monitoring.review(
    workspaceId,
    detection.id,
    "suspected_infringement",
  );
  const caseId = (
    await new CaseService(
      works,
      detections,
      cases,
      dependencies,
    ).createFromDetection(workspaceId, detection.id)
  ).id;
  const scanner: MalwareScanner = {
    scan: async () => ({
      scanner: "test-scanner-v1",
      verdict: "clean",
    }),
  };
  const validator: VaultFormatValidator = {
    contentType: "image/png",
    validate: async () => ({
      validator: "test-png-validator-v1",
      verdict: "valid",
    }),
  };
  return {
    attachments,
    caseId,
    dependencies,
    formats: new CaseEvidenceFormatValidationService(
      attachments,
      objects,
      [validator],
      dependencies,
    ),
    malware: new CaseEvidenceMalwareScanService(
      attachments,
      objects,
      scanner,
      dependencies,
    ),
    objects,
    setNow: (value: string) => {
      now = new Date(value);
    },
    uploads: new CaseEvidenceAttachmentService(
      cases,
      attachments,
      objects,
      dependencies,
    ),
    workspaceId,
  };
}

async function collect(
  source: AsyncIterable<Uint8Array>,
): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of source) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
