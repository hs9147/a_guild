import { describe, expect, it } from "vitest";

import { VaultFile } from "../src/index.js";

function dependencies() {
  return {
    clock: {
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    },
    ids: {
      next: () => "file-1",
    },
  };
}

describe("VaultFile", () => {
  it("normalizes the file name and quarantines a verified upload", () => {
    const file = VaultFile.create(
      {
        clientSha256:
          "A".repeat(64),
        contentType: "image/png",
        expectedSizeBytes: 4,
        expiresAt: "2026-07-26T00:15:00.000Z",
        fileKind: "source",
        fileName: "../원본.png",
        objectKey: "quarantine/workspace/work/file-1",
        versionNumber: 1,
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies(),
    );
    file.recordInspection(
      {
        contentType: "image/png",
        detectedContentType: "image/png",
        sha256: "a".repeat(64),
        sizeBytes: 4,
      },
      dependencies(),
    );

    expect(file.response()).toMatchObject({
      actualSizeBytes: 4,
      clientSha256: "a".repeat(64),
      detectedContentType: "image/png",
      fileName: "원본.png",
      sha256: "a".repeat(64),
      status: "quarantined",
      visibility: "monitoring",
      visibilityChangedBySubject: "system",
    });
    expect(file.response()).not.toHaveProperty("objectKey");
  });

  it("changes derivative visibility without exposing internal object keys", () => {
    const file = VaultFile.create(
      {
        contentType: "image/png",
        expectedSizeBytes: 4,
        expiresAt: "2026-07-26T00:15:00.000Z",
        fileKind: "source",
        fileName: "visibility.png",
        objectKey: "quarantine/workspace/work/file-1",
        versionNumber: 1,
        visibility: "private",
        visibilityChangedBySubject: "artist-1",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies(),
    );

    expect(
      file.changeVisibility("public", "editor-1", dependencies()),
    ).toBe(true);
    expect(
      file.changeVisibility("public", "another-editor", dependencies()),
    ).toBe(false);
    expect(file.response()).toMatchObject({
      visibility: "public",
      visibilityChangedAt: "2026-07-26T00:00:00.000Z",
      visibilityChangedBySubject: "editor-1",
    });
    expect(file.response()).not.toHaveProperty("objectKey");
    expect(file.response()).not.toHaveProperty("derivativeObjectKey");
  });

  it("rejects an object whose actual size differs", () => {
    const file = VaultFile.create(
      {
        contentType: "image/webp",
        expectedSizeBytes: 5,
        expiresAt: "2026-07-26T00:15:00.000Z",
        fileKind: "public",
        fileName: "preview.webp",
        objectKey: "quarantine/workspace/work/file-1",
        versionNumber: 1,
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies(),
    );
    file.recordInspection(
      {
        contentType: "image/webp",
        detectedContentType: "image/webp",
        sha256: "b".repeat(64),
        sizeBytes: 4,
      },
      dependencies(),
    );

    expect(file.response()).toMatchObject({
      failureCode: "size_mismatch",
      status: "rejected",
    });
  });

  it("rejects a recognized signature that differs from the declared MIME", () => {
    const file = VaultFile.create(
      {
        contentType: "image/png",
        expectedSizeBytes: 5,
        expiresAt: "2026-07-26T00:15:00.000Z",
        fileKind: "source",
        fileName: "disguised.png",
        objectKey: "quarantine/workspace/work/file-1",
        versionNumber: 1,
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies(),
    );
    file.recordInspection(
      {
        contentType: "image/png",
        detectedContentType: "application/pdf",
        sha256: "c".repeat(64),
        sizeBytes: 5,
      },
      dependencies(),
    );

    expect(file.response()).toMatchObject({
      detectedContentType: "application/pdf",
      failureCode: "file_signature_mismatch",
      status: "rejected",
    });
  });

  it("rejects an object whose signature is not recognized", () => {
    const file = VaultFile.create(
      {
        contentType: "image/png",
        expectedSizeBytes: 4,
        expiresAt: "2026-07-26T00:15:00.000Z",
        fileKind: "source",
        fileName: "unknown.png",
        objectKey: "quarantine/workspace/work/file-1",
        versionNumber: 1,
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies(),
    );
    file.recordInspection(
      {
        contentType: "image/png",
        detectedContentType: null,
        sha256: "d".repeat(64),
        sizeBytes: 4,
      },
      dependencies(),
    );

    expect(file.response()).toMatchObject({
      failureCode: "file_signature_unrecognized",
      status: "rejected",
    });
    expect(file.response()).not.toHaveProperty("detectedContentType");
  });

  it("records immutable source storage and a public derivative", () => {
    const snapshot = {
      actualSizeBytes: 4,
      contentType: "image/png",
      createdAt: "2026-07-26T00:00:00.000Z",
      detectedContentType: "image/png",
      expectedSizeBytes: 4,
      expiresAt: "2026-07-26T00:15:00.000Z",
      fileKind: "source" as const,
      fileName: "original.png",
      formatValidationCompletedAt:
        "2026-07-26T00:00:00.000Z",
      formatValidator: "png-structure-v1",
      id: "file-1",
      malwareScanCompletedAt: "2026-07-26T00:00:00.000Z",
      malwareScanner: "clamav",
      objectKey: "quarantine/workspace-1/work-1/file-1",
      sha256: "a".repeat(64),
      status: "validated" as const,
      updatedAt: "2026-07-26T00:00:00.000Z",
      versionNumber: 1,
      workId: "work-1",
      workspaceId: "workspace-1",
    };
    const file = VaultFile.restore(snapshot);

    expect(
      file.recordSourceStorage(
        `source/workspace-1/work-1/file-1/${"a".repeat(64)}`,
        dependencies(),
      ),
    ).toBe(true);
    expect(
      file.recordDerivative(
        {
          contentType: "image/webp",
          height: 600,
          objectKey:
            "public/workspace-1/work-1/file-1/monitoring-v1.webp",
          processor: "sharp-webp-v1",
          sha256: "b".repeat(64),
          sizeBytes: 1234,
          width: 800,
        },
        dependencies(),
      ),
    ).toBe(true);

    expect(file.snapshot()).toMatchObject({
      derivativeContentType: "image/webp",
      derivativeHeight: 600,
      derivativeObjectKey:
        "public/workspace-1/work-1/file-1/monitoring-v1.webp",
      derivativeProcessor: "sharp-webp-v1",
      derivativeSha256: "b".repeat(64),
      derivativeSizeBytes: 1234,
      derivativeWidth: 800,
      sourceStoredAt: "2026-07-26T00:00:00.000Z",
      status: "available",
    });
    expect(file.response()).not.toHaveProperty("objectKey");
    expect(file.response()).not.toHaveProperty(
      "derivativeObjectKey",
    );
  });
});
