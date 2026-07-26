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
        sha256: "a".repeat(64),
        sizeBytes: 4,
      },
      dependencies(),
    );

    expect(file.response()).toMatchObject({
      actualSizeBytes: 4,
      clientSha256: "a".repeat(64),
      fileName: "원본.png",
      sha256: "a".repeat(64),
      status: "quarantined",
    });
    expect(file.response()).not.toHaveProperty("objectKey");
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
});
