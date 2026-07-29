import {
  VaultFile,
  VaultPublicationService,
  type OutboxEvent,
  type VaultDerivativeTransformer,
  type VaultFileRepository,
  type VaultFileSnapshot,
  type VaultObjectStore,
} from "../src/index.js";
import { describe, expect, it, vi } from "vitest";

const dependencies = {
  clock: {
    now: () => new Date("2026-07-29T01:00:00.000Z"),
  },
  ids: {
    next: () => "available-event-1",
  },
};

describe("VaultPublicationService", () => {
  it("promotes a source, creates one deterministic derivative and is idempotent", async () => {
    const repository = new RecordingRepository(validatedFile());
    const sourceObjects = objectStore();
    const publicObjects = objectStore();
    const transformer: VaultDerivativeTransformer = {
      supports: (contentType) => contentType === "image/png",
      transform: vi.fn(async () => ({
        body: Uint8Array.from([8, 9, 10]),
        contentType: "image/webp",
        height: 600,
        processor: "sharp-webp-v1",
        width: 800,
      })),
    };
    const service = new VaultPublicationService(
      repository,
      sourceObjects,
      publicObjects,
      [transformer],
      dependencies,
    );

    const first = await service.publish("workspace-1", "file-1");
    const repeated = await service.publish("workspace-1", "file-1");

    expect(first).toMatchObject({
      derivativeContentType: "image/webp",
      derivativeHeight: 600,
      derivativeObjectKey:
        "public/workspace-1/work-1/file-1/monitoring-v1.webp",
      derivativeProcessor: "sharp-webp-v1",
      derivativeSha256: "b".repeat(64),
      derivativeSizeBytes: 3,
      derivativeWidth: 800,
      objectKey: `source/workspace-1/work-1/file-1/${"a".repeat(64)}`,
      sourceStoredAt: "2026-07-29T01:00:00.000Z",
      status: "available",
    });
    expect(repeated.status).toBe("available");
    expect(sourceObjects.copyObject).toHaveBeenCalledOnce();
    expect(transformer.transform).toHaveBeenCalledOnce();
    expect(publicObjects.storeObject).toHaveBeenCalledOnce();
    expect(repository.events).toEqual([
      expect.objectContaining({
        aggregateId: "file-1",
        type: "vault.file.available",
      }),
    ]);
  });

  it("publishes a PDF when a restricted renderer is configured", async () => {
    const repository = new RecordingRepository(
      validatedFile({
        contentType: "application/pdf",
        detectedContentType: "application/pdf",
        fileName: "original.pdf",
      }),
    );
    const sourceObjects = objectStore();
    const publicObjects = objectStore();
    const transform = vi.fn(async () => ({
      body: Uint8Array.from([4, 5, 6]),
      contentType: "image/webp",
      height: 1_584,
      processor: "pdfjs-container-v1",
      width: 1_224,
    }));
    const service = new VaultPublicationService(
      repository,
      sourceObjects,
      publicObjects,
      [
        {
          supports: (contentType) =>
            contentType === "application/pdf",
          transform,
        },
      ],
      dependencies,
    );

    const result = await service.publish("workspace-1", "file-1");

    expect(result).toMatchObject({
      derivativeProcessor: "pdfjs-container-v1",
      sourceStoredAt: "2026-07-29T01:00:00.000Z",
      status: "available",
    });
    expect(transform).toHaveBeenCalledWith(
      "application/pdf",
      expect.anything(),
    );
    expect(sourceObjects.copyObject).toHaveBeenCalledOnce();
    expect(publicObjects.storeObject).toHaveBeenCalledOnce();
    expect(repository.events).toEqual([
      expect.objectContaining({
        type: "vault.file.available",
      }),
    ]);
  });

  it("keeps a supported format validated when its renderer policy declines it", async () => {
    const repository = new RecordingRepository(
      validatedFile({
        contentType: "image/vnd.adobe.photoshop",
        detectedContentType: "image/vnd.adobe.photoshop",
        fileName: "original.psd",
      }),
    );
    const sourceObjects = objectStore();
    const publicObjects = objectStore();
    const transform = vi.fn(async () => null);
    const service = new VaultPublicationService(
      repository,
      sourceObjects,
      publicObjects,
      [
        {
          supports: (contentType) =>
            contentType === "image/vnd.adobe.photoshop",
          transform,
        },
      ],
      dependencies,
    );

    const result = await service.publish("workspace-1", "file-1");

    expect(result).toMatchObject({
      sourceStoredAt: "2026-07-29T01:00:00.000Z",
      status: "validated",
    });
    expect(sourceObjects.copyObject).toHaveBeenCalledOnce();
    expect(transform).toHaveBeenCalledOnce();
    expect(publicObjects.storeObject).not.toHaveBeenCalled();
    expect(repository.events).toEqual([]);
  });

  it("persists the immutable source before a retryable transform failure", async () => {
    const repository = new RecordingRepository(validatedFile());
    const sourceObjects = objectStore();
    const service = new VaultPublicationService(
      repository,
      sourceObjects,
      objectStore(),
      [
        {
          supports: () => true,
          transform: async () => {
            throw new Error("decoder unavailable");
          },
        },
      ],
      dependencies,
    );

    await expect(
      service.publish("workspace-1", "file-1"),
    ).rejects.toThrow("decoder unavailable");
    await expect(
      repository.findById("workspace-1", "file-1"),
    ).resolves.toMatchObject({
      sourceStoredAt: "2026-07-29T01:00:00.000Z",
      status: "validated",
    });
    expect(repository.saveCount).toBe(1);
    expect(repository.events).toEqual([]);
  });
});

class RecordingRepository implements VaultFileRepository {
  readonly events: OutboxEvent[] = [];
  saveCount = 0;

  constructor(private snapshot: VaultFileSnapshot) {}

  async findAllByWork(): Promise<VaultFileSnapshot[]> {
    return [structuredClone(this.snapshot)];
  }

  async findById(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileSnapshot | null> {
    return this.snapshot.workspaceId === workspaceId &&
      this.snapshot.id === fileId
      ? structuredClone(this.snapshot)
      : null;
  }

  async nextVersionNumber(): Promise<number> {
    return 2;
  }

  async save(
    file: VaultFile,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    this.snapshot = file.snapshot();
    this.events.push(...events);
    this.saveCount += 1;
  }
}

function validatedFile(
  overrides: Partial<VaultFileSnapshot> = {},
): VaultFileSnapshot {
  return {
    actualSizeBytes: 8,
    contentType: "image/png",
    createdAt: "2026-07-29T00:00:00.000Z",
    detectedContentType: "image/png",
    expectedSizeBytes: 8,
    expiresAt: "2026-07-29T00:15:00.000Z",
    fileKind: "source",
    fileName: "original.png",
    formatValidationCompletedAt: "2026-07-29T00:30:00.000Z",
    formatValidator: "png-structure-v1",
    id: "file-1",
    malwareScanCompletedAt: "2026-07-29T00:20:00.000Z",
    malwareScanner: "clamav",
    objectKey: "quarantine/workspace-1/work-1/file-1",
    receivedAt: "2026-07-29T00:00:00.000Z",
    sha256: "a".repeat(64),
    status: "validated",
    updatedAt: "2026-07-29T00:30:00.000Z",
    versionNumber: 1,
    workId: "work-1",
    workspaceId: "workspace-1",
    ...overrides,
  };
}

function objectStore(): VaultObjectStore & {
  copyObject: ReturnType<typeof vi.fn>;
  storeObject: ReturnType<typeof vi.fn>;
} {
  return {
    copyObject: vi.fn(async () => undefined),
    createUploadTarget: async () => ({
      expiresAt: "2026-07-29T00:15:00.000Z",
      headers: {},
      method: "PUT",
      url: "https://example.test/upload",
    }),
    inspectAndHash: async () => ({
      contentType: "image/png",
      headBytes: Uint8Array.from([]),
      sha256: "a".repeat(64),
      sizeBytes: 8,
    }),
    readObject: async () =>
      (async function* () {
        yield Uint8Array.from([1, 2, 3]);
      })(),
    storeObject: vi.fn(async () => ({
      sha256: "b".repeat(64),
      sizeBytes: 3,
    })),
  };
}
