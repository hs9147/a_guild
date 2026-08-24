import type {
  DetectionProvider,
  VaultFileRepository,
  VaultFileSnapshot,
  VaultObjectStore,
  WorkRepository,
} from "../src/index.js";
import {
  DomainNotFoundError,
  WorkMonitoringService,
} from "../src/index.js";
import type {
  DetectionResponse,
  WorkResponse,
} from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

describe("WorkMonitoringService", () => {
  it("searches only the newest public derivative and records unique matches", async () => {
    const readObject = vi.fn(async (objectKey: string) => {
      expect(objectKey).toBe("public/work-1/v2.webp");
      return fragmented(Buffer.from("public-webp"), 3);
    });
    const search = vi.fn(async (asset) => {
      expect(Object.keys(asset).sort()).toEqual([
        "body",
        "contentType",
      ]);
      expect(asset.contentType).toBe("image/webp");
      expect(await collect(asset.body)).toEqual(
        Buffer.from("public-webp"),
      );

      return [
        {
          matchType: "partial" as const,
          sourceUrl:
            "https://example.com/art?utm_source=provider",
        },
        {
          imageUrl: "https://cdn.example.com/art.webp",
          matchType: "exact" as const,
          sourceUrl: "https://example.com/art",
        },
        {
          matchType: "similar" as const,
          sourceUrl: "https://another.example/art",
        },
      ];
    });
    const record = vi.fn(async (command) =>
      detection(command, `detection-${record.mock.calls.length}`),
    );
    const service = new WorkMonitoringService(
      workRepository(activeWork()),
      fileRepository([
        availableFile(1, "public/work-1/v1.webp"),
        availableFile(2, "public/work-1/v2.webp"),
      ]),
      objectStore(readObject),
      provider(search),
      { record },
    );

    await expect(
      service.monitor("workspace-1", "work-1"),
    ).resolves.toEqual({
      derivativeFileId: "file-2",
      matchesReceived: 3,
      provider: "test-provider",
      recorded: 2,
      status: "completed",
    });
    expect(readObject).toHaveBeenCalledOnce();
    expect(search).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledTimes(2);
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      imageUrl: "https://cdn.example.com/art.webp",
      matchType: "exact",
      provider: "test-provider",
      sourceUrl: "https://example.com/art",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
  });

  it("skips inactive works and unavailable or unsupported derivatives", async () => {
    const search = vi.fn();
    const readObject = vi.fn();
    const record = vi.fn();
    const inactive = new WorkMonitoringService(
      workRepository({
        ...activeWork(),
        status: "archived",
      }),
      fileRepository([availableFile(1, "public/v1.webp")]),
      objectStore(readObject),
      provider(search),
      { record },
    );
    const unavailable = new WorkMonitoringService(
      workRepository(activeWork()),
      fileRepository([
        {
          ...availableFile(1, "public/v1.webp"),
          status: "validated",
        },
      ]),
      objectStore(readObject),
      provider(search),
      { record },
    );
    const unsupported = new WorkMonitoringService(
      workRepository(activeWork()),
      fileRepository([availableFile(1, "public/v1.webp")]),
      objectStore(readObject),
      {
        ...provider(search),
        supports: () => false,
      },
      { record },
    );
    const privateDerivative = new WorkMonitoringService(
      workRepository(activeWork()),
      fileRepository([
        { ...availableFile(1, "public/v1.webp"), visibility: "private" },
      ]),
      objectStore(readObject),
      provider(search),
      { record },
    );

    await expect(
      inactive.monitor("workspace-1", "work-1"),
    ).resolves.toEqual({
      provider: "test-provider",
      reason: "work_not_active",
      status: "skipped",
    });
    await expect(
      unavailable.monitor("workspace-1", "work-1"),
    ).resolves.toEqual({
      provider: "test-provider",
      reason: "derivative_unavailable",
      status: "skipped",
    });
    await expect(
      unsupported.monitor("workspace-1", "work-1"),
    ).resolves.toEqual({
      provider: "test-provider",
      reason: "derivative_unsupported",
      status: "skipped",
    });
    await expect(
      privateDerivative.monitor("workspace-1", "work-1"),
    ).resolves.toEqual({
      provider: "test-provider",
      reason: "derivative_unavailable",
      status: "skipped",
    });
    expect(readObject).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects a missing work without contacting storage or a provider", async () => {
    const readObject = vi.fn();
    const search = vi.fn();
    const service = new WorkMonitoringService(
      workRepository(null),
      fileRepository([]),
      objectStore(readObject),
      provider(search),
      { record: vi.fn() },
    );

    await expect(
      service.monitor("workspace-1", "missing"),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
    expect(readObject).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
  });
});

function provider(
  search: DetectionProvider["search"],
): DetectionProvider {
  return {
    id: "test-provider",
    search,
    supports: () => true,
  };
}

function workRepository(
  work: WorkResponse | null,
): WorkRepository {
  return {
    findAllByWorkspace: async () => (work ? [work] : []),
    findById: async () => work,
    save: async () => undefined,
  };
}

function fileRepository(
  files: VaultFileSnapshot[],
): VaultFileRepository {
  return {
    findAllByWork: async () => files,
    findById: async () => null,
    nextVersionNumber: async () => files.length + 1,
    save: async () => undefined,
  };
}

function objectStore(
  readObject: VaultObjectStore["readObject"],
): VaultObjectStore {
  return {
    createUploadTarget: async () => ({
      expiresAt: "2026-07-29T00:00:00.000Z",
      headers: {},
      method: "PUT",
      url: "https://upload.example",
    }),
    inspectAndHash: async () => ({
      contentType: "image/webp",
      headBytes: new Uint8Array(),
      sha256: "a".repeat(64),
      sizeBytes: 1,
    }),
    readObject,
  };
}

function activeWork(): WorkResponse {
  return {
    createdAt: "2026-07-29T00:00:00.000Z",
    id: "work-1",
    status: "active",
    title: "work",
    updatedAt: "2026-07-29T00:00:00.000Z",
    workspaceId: "workspace-1",
  };
}

function availableFile(
  versionNumber: number,
  derivativeObjectKey: string,
): VaultFileSnapshot {
  return {
    contentType: "image/png",
    createdAt: "2026-07-29T00:00:00.000Z",
    derivativeContentType: "image/webp",
    derivativeCreatedAt: "2026-07-29T00:04:00.000Z",
    derivativeHeight: 600,
    derivativeObjectKey,
    derivativeProcessor: "sharp-container-v1",
    derivativeSha256: "b".repeat(64),
    derivativeSizeBytes: 11,
    derivativeWidth: 800,
    expectedSizeBytes: 10,
    expiresAt: "2026-07-29T00:15:00.000Z",
    fileKind: "source",
    fileName: "original.png",
    id: `file-${versionNumber}`,
    objectKey: `source/work-1/${versionNumber}`,
    status: "available",
    updatedAt: "2026-07-29T00:04:00.000Z",
    versionNumber,
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function detection(
  command: {
    imageUrl?: string;
    matchType: "exact" | "partial" | "similar";
    provider: string;
    sourceUrl: string;
    workId: string;
    workspaceId: string;
  },
  id: string,
): DetectionResponse {
  return {
    createdAt: "2026-07-29T00:00:00.000Z",
    detectedAt: "2026-07-29T00:00:00.000Z",
    domain: new URL(command.sourceUrl).hostname,
    firstSeenAt: "2026-07-29T00:00:00.000Z",
    id,
    lastSeenAt: "2026-07-29T00:00:00.000Z",
    matchType: command.matchType,
    occurrenceCount: 1,
    provider: command.provider,
    reviewStatus: "pending",
    sourceUrl: command.sourceUrl,
    updatedAt: "2026-07-29T00:00:00.000Z",
    workId: command.workId,
    workspaceId: command.workspaceId,
    ...(command.imageUrl ? { imageUrl: command.imageUrl } : {}),
  };
}

async function collect(
  source: AsyncIterable<Uint8Array>,
): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of source) {
    chunks.push(Buffer.from(chunk));
  }

  return Buffer.concat(chunks);
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
