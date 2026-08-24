import { describe, expect, it, vi } from "vitest";

import {
  DomainConflictError,
  DomainNotFoundError,
  VaultService,
  type VaultFileSnapshot,
} from "../src/index.js";

describe("VaultService public derivative access", () => {
  it("issues a short target only for a verified public derivative", async () => {
    const file = availableFile();
    const createDownloadTarget = vi.fn(async (input) => ({
      expiresAt: input.expiresAt,
      headers: {},
      method: "GET" as const,
      url: "https://public-download.example/derivative.webp",
    }));
    const service = new VaultService(
      {
        findAllByWorkspace: async () => [],
        findById: async () => null,
        findPageByWorkspace: async () => [],
        save: async () => undefined,
      },
      {
        findAllByWork: async () => [file],
        findById: async (_workspaceId, fileId) =>
          fileId === file.id ? structuredClone(file) : null,
        findPageByWork: async () => [file],
        nextVersionNumber: async () => 2,
        save: async () => undefined,
      },
      objectStore(),
      {
        clock: { now: () => new Date("2026-08-20T03:00:00.000Z") },
        ids: { next: () => "id-1" },
      },
      {
        publicDerivativeStore: {
          ...objectStore(),
          createDownloadTarget,
          inspectAndHash: async () => ({
            contentType: "image/webp",
            headBytes: new Uint8Array(),
            sha256: "b".repeat(64),
            sizeBytes: 11,
          }),
        },
        publicDownloadTtlMs: 60_000,
      },
    );

    await expect(
      service.createPublicDerivativeTarget("workspace-1", "file-1"),
    ).resolves.toMatchObject({
      expiresAt: "2026-08-20T03:01:00.000Z",
      method: "GET",
    });
    expect(createDownloadTarget).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: "image/webp",
        fileId: "file-1",
        objectKey: "public/workspace-1/work-1/file-1.webp",
      }),
    );

    file.visibility = "private";
    await expect(
      service.createPublicDerivativeTarget("workspace-1", "file-1"),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
    file.visibility = "public";
    file.derivativeSha256 = "c".repeat(64);
    await expect(
      service.createPublicDerivativeTarget("workspace-1", "file-1"),
    ).rejects.toBeInstanceOf(DomainConflictError);
  });
});

function availableFile(): VaultFileSnapshot {
  return {
    contentType: "image/png",
    createdAt: "2026-08-20T00:00:00.000Z",
    derivativeContentType: "image/webp",
    derivativeCreatedAt: "2026-08-20T00:04:00.000Z",
    derivativeHeight: 600,
    derivativeObjectKey: "public/workspace-1/work-1/file-1.webp",
    derivativeProcessor: "sharp-container-v1",
    derivativeSha256: "b".repeat(64),
    derivativeSizeBytes: 11,
    derivativeWidth: 800,
    expectedSizeBytes: 10,
    expiresAt: "2026-08-20T00:15:00.000Z",
    fileKind: "source",
    fileName: "original.png",
    id: "file-1",
    objectKey: "source/workspace-1/work-1/file-1",
    status: "available",
    updatedAt: "2026-08-20T00:04:00.000Z",
    versionNumber: 1,
    visibility: "public",
    visibilityChangedAt: "2026-08-20T00:00:00.000Z",
    visibilityChangedBySubject: "artist-1",
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function objectStore() {
  return {
    createUploadTarget: async () => ({
      expiresAt: "2026-08-20T00:15:00.000Z",
      headers: {},
      method: "PUT" as const,
      url: "https://upload.example",
    }),
    inspectAndHash: async () => ({
      contentType: "image/png",
      headBytes: new Uint8Array(),
      sha256: "a".repeat(64),
      sizeBytes: 10,
    }),
    readObject: async () => (async function* () {})(),
  };
}
