import {
  VaultFile,
  VaultFormatValidationService,
  type OutboxEvent,
  type VaultFileRepository,
  type VaultFileSnapshot,
  type VaultFormatValidator,
  type VaultObjectStore,
} from "../src/index.js";
import { describe, expect, it, vi } from "vitest";

const dependencies = {
  clock: {
    now: () => new Date("2026-07-28T01:00:00.000Z"),
  },
  ids: {
    next: () => "format-event-1",
  },
};

describe("VaultFormatValidationService", () => {
  it("marks a supported verified file as validated and is idempotent", async () => {
    const repository = new RecordingVaultFileRepository(verifiedFile());
    const validator: VaultFormatValidator = {
      contentType: "image/png",
      validate: vi.fn(async () => ({
        validator: "png-structure-v1",
        verdict: "valid" as const,
      })),
    };
    const service = new VaultFormatValidationService(
      repository,
      objectStore(),
      [validator],
      dependencies,
    );

    const first = await service.validate("workspace-1", "file-1");
    const repeated = await service.validate("workspace-1", "file-1");

    expect(first).toMatchObject({
      formatValidationCompletedAt: "2026-07-28T01:00:00.000Z",
      formatValidator: "png-structure-v1",
      status: "validated",
    });
    expect(repeated.status).toBe("validated");
    expect(validator.validate).toHaveBeenCalledOnce();
    expect(repository.events).toEqual([
      expect.objectContaining({
        aggregateId: "file-1",
        type: "vault.file.validated",
      }),
    ]);
  });

  it("rejects a trailing-data result with a dedicated failure code", async () => {
    const repository = new RecordingVaultFileRepository(verifiedFile());
    const service = new VaultFormatValidationService(
      repository,
      objectStore(),
      [
        {
          contentType: "image/png",
          validate: async () => ({
            failureCode: "polyglot_suspected",
            validator: "png-structure-v1",
            verdict: "invalid",
          }),
        },
      ],
      dependencies,
    );

    const result = await service.validate("workspace-1", "file-1");

    expect(result).toMatchObject({
      failureCode: "polyglot_suspected",
      formatValidator: "png-structure-v1",
      status: "rejected",
    });
    expect(repository.events).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          failureCode: "polyglot_suspected",
        }),
        type: "vault.file.rejected",
      }),
    ]);
  });

  it("fails safely when a verified MIME has no registered validator", async () => {
    const file = verifiedFile({
      contentType: "application/pdf",
      detectedContentType: "application/pdf",
      fileName: "original.pdf",
    });
    const repository = new RecordingVaultFileRepository(file);
    const objects = objectStore();
    const readObject = vi.spyOn(objects, "readObject");
    const service = new VaultFormatValidationService(
      repository,
      objects,
      [],
      dependencies,
    );

    await expect(
      service.validate("workspace-1", "file-1"),
    ).rejects.toThrow("등록된 Vault 형식 검사기가 없습니다");
    expect(readObject).not.toHaveBeenCalled();
    expect(repository.saveCount).toBe(0);
    expect(repository.events).toEqual([]);
  });

  it("leaves the file verified when parsing infrastructure fails", async () => {
    const repository = new RecordingVaultFileRepository(verifiedFile());
    const service = new VaultFormatValidationService(
      repository,
      objectStore(),
      [
        {
          contentType: "image/png",
          validate: async () => {
            throw new Error("stream interrupted");
          },
        },
      ],
      dependencies,
    );

    await expect(
      service.validate("workspace-1", "file-1"),
    ).rejects.toThrow("stream interrupted");
    await expect(
      repository.findById("workspace-1", "file-1"),
    ).resolves.toMatchObject({ status: "verified" });
    expect(repository.saveCount).toBe(0);
  });
});

class RecordingVaultFileRepository implements VaultFileRepository {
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

function verifiedFile(
  overrides: Partial<VaultFileSnapshot> = {},
): VaultFileSnapshot {
  return {
    actualSizeBytes: 8,
    contentType: "image/png",
    createdAt: "2026-07-28T00:00:00.000Z",
    detectedContentType: "image/png",
    expectedSizeBytes: 8,
    expiresAt: "2026-07-28T00:15:00.000Z",
    fileKind: "source",
    fileName: "original.png",
    id: "file-1",
    malwareScanCompletedAt: "2026-07-28T00:30:00.000Z",
    malwareScanner: "clamav",
    objectKey: "quarantine/workspace-1/work-1/file-1",
    receivedAt: "2026-07-28T00:00:00.000Z",
    sha256: "a".repeat(64),
    status: "verified",
    updatedAt: "2026-07-28T00:30:00.000Z",
    versionNumber: 1,
    workId: "work-1",
    workspaceId: "workspace-1",
    ...overrides,
  };
}

function objectStore(): VaultObjectStore {
  return {
    createUploadTarget: async () => ({
      expiresAt: "2026-07-28T00:15:00.000Z",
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
  };
}
