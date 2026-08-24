import type {
  CreateVaultUploadRequest,
  CreateVaultUploadResponse,
  VaultFileResponse,
  VaultDownloadTargetResponse,
  VaultFileVisibility,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  VaultFile,
  type VaultFileDependencies,
} from "../model/vault-file.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";
import {
  VaultObjectNotFoundError,
  type VaultObjectStore,
} from "../ports/vault-object-store.js";
import type { WorkRepository } from "../ports/work-repository.js";
import { detectVaultContentType } from "./vault-file-signature.js";

export interface CreateVaultUploadCommand
  extends CreateVaultUploadRequest {
  createdBySubject?: string;
  workId: string;
  workspaceId: string;
}

export interface VaultServiceOptions {
  allowedContentTypes?: readonly string[];
  maxFileSizeBytes?: number;
  uploadTtlMs?: number;
  publicDerivativeStore?: VaultObjectStore;
  publicDownloadTtlMs?: number;
}

const DEFAULT_ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/tiff",
  "image/vnd.adobe.photoshop",
  "image/webp",
] as const;

export class VaultService {
  readonly maxFileSizeBytes: number;
  private readonly allowedContentTypes: ReadonlySet<string>;
  private readonly uploadTtlMs: number;
  private readonly publicDerivativeStore: VaultObjectStore | undefined;
  private readonly publicDownloadTtlMs: number;

  constructor(
    private readonly works: WorkRepository,
    private readonly files: VaultFileRepository,
    private readonly objects: VaultObjectStore,
    private readonly dependencies: VaultFileDependencies,
    options: VaultServiceOptions = {},
  ) {
    this.maxFileSizeBytes =
      options.maxFileSizeBytes ?? 100 * 1024 * 1024;
    this.uploadTtlMs = options.uploadTtlMs ?? 15 * 60 * 1_000;
    this.allowedContentTypes = new Set(
      options.allowedContentTypes ?? DEFAULT_ALLOWED_CONTENT_TYPES,
    );
    this.publicDerivativeStore = options.publicDerivativeStore;
    this.publicDownloadTtlMs = options.publicDownloadTtlMs ?? 5 * 60_000;
  }

  async createUpload(
    command: CreateVaultUploadCommand,
  ): Promise<CreateVaultUploadResponse> {
    if (command.fileKind !== "source") {
      throw new DomainValidationError(
        "공개 파일은 검증된 source에서 서버가 생성해야 합니다.",
      );
    }

    const work = await this.works.findById(
      command.workspaceId,
      command.workId,
    );

    if (!work) {
      throw new DomainNotFoundError("업로드 대상 작품을 찾을 수 없습니다.");
    }

    if (work.status === "archived") {
      throw new DomainConflictError(
        "보관된 작품에는 새 파일을 업로드할 수 없습니다.",
      );
    }

    const contentType = command.contentType
      .split(";", 1)[0]
      ?.trim()
      .toLowerCase();

    if (!contentType || !this.allowedContentTypes.has(contentType)) {
      throw new DomainValidationError(
        "지원하지 않는 파일 Content-Type입니다.",
      );
    }

    if (
      !Number.isSafeInteger(command.sizeBytes) ||
      command.sizeBytes <= 0 ||
      command.sizeBytes > this.maxFileSizeBytes
    ) {
      throw new DomainValidationError(
        `파일 크기는 1바이트 이상 ${this.maxFileSizeBytes}바이트 이하여야 합니다.`,
      );
    }

    const fileId = this.dependencies.ids.next();
    const expiresAt = new Date(
      this.dependencies.clock.now().getTime() + this.uploadTtlMs,
    ).toISOString();
    const versionNumber = await this.files.nextVersionNumber(
      command.workspaceId,
      command.workId,
    );
    const objectKey = quarantineObjectKey(
      command.workspaceId,
      command.workId,
      fileId,
    );
    const file = VaultFile.create(
      {
        clientSha256: command.clientSha256,
        contentType,
        expectedSizeBytes: command.sizeBytes,
        expiresAt,
        fileKind: command.fileKind,
        fileName: command.fileName,
        objectKey,
        versionNumber,
        ...(command.visibility ? { visibility: command.visibility } : {}),
        visibilityChangedBySubject: command.createdBySubject ?? "system",
        workId: command.workId,
        workspaceId: command.workspaceId,
      },
      {
        clock: this.dependencies.clock,
        ids: { next: () => fileId },
      },
    );

    await this.files.save(file);
    const target = await this.objects.createUploadTarget({
      clientSha256: command.clientSha256.toLowerCase(),
      contentType,
      expiresAt,
      fileId,
      objectKey,
      sizeBytes: command.sizeBytes,
    });

    return {
      file: file.response(),
      target,
    };
  }

  async completeUpload(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileResponse> {
    const snapshot = await this.files.findById(workspaceId, fileId);

    if (!snapshot) {
      throw new DomainNotFoundError("업로드 파일을 찾을 수 없습니다.");
    }

    const file = VaultFile.restore(snapshot);

    if (!file.isPending()) {
      return file.response();
    }

    if (file.rejectIfExpired(this.dependencies)) {
      await this.files.save(file);
      return file.response();
    }

    let inspection;

    try {
      inspection = await this.objects.inspectAndHash(snapshot.objectKey);
    } catch (error) {
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError(
          "업로드된 객체를 아직 찾을 수 없습니다.",
        );
      }

      throw error;
    }

    const detectedContentType = detectVaultContentType(
      inspection.headBytes,
    );
    file.recordInspection(
      {
        contentType: inspection.contentType,
        detectedContentType,
        sha256: inspection.sha256,
        sizeBytes: inspection.sizeBytes,
      },
      this.dependencies,
    );
    const updated = file.snapshot();
    const events =
      updated.status === "quarantined" &&
      updated.receivedAt &&
      updated.sha256
        ? [
            createOutboxEvent(
              {
                aggregateId: updated.id,
                aggregateType: "vault_file",
                occurredAt: updated.receivedAt,
                payload: {
                  detectedContentType:
                    updated.detectedContentType,
                  fileKind: updated.fileKind,
                  workId: updated.workId,
                },
                type: "vault.file.quarantined",
                workspaceId: updated.workspaceId,
              },
              this.dependencies,
            ),
          ]
        : [];

    await this.files.save(file, events);
    return file.response();
  }

  async listFiles(
    workspaceId: string,
    workId: string,
  ): Promise<VaultFileResponse[]> {
    const work = await this.works.findById(workspaceId, workId);

    if (!work) {
      throw new DomainNotFoundError("작품을 찾을 수 없습니다.");
    }

    const files = await this.files.findAllByWork(workspaceId, workId);
    return files.map((snapshot) => VaultFile.restore(snapshot).response());
  }

  async changeVisibility(
    workspaceId: string,
    fileId: string,
    visibility: VaultFileVisibility,
    changedBySubject: string,
  ): Promise<VaultFileResponse> {
    const snapshot = await this.files.findById(workspaceId, fileId);
    if (!snapshot) throw new DomainNotFoundError("Vault 파일을 찾을 수 없습니다.");
    const file = VaultFile.restore(snapshot);
    if (!file.changeVisibility(visibility, changedBySubject, this.dependencies)) {
      return file.response();
    }
    const updated = file.snapshot();
    await this.files.save(file, [
      createOutboxEvent(
        {
          aggregateId: updated.id,
          aggregateType: "vault_file",
          occurredAt: updated.visibilityChangedAt,
          payload: {
            fromVisibility: snapshot.visibility ?? "monitoring",
            toVisibility: updated.visibility,
            workId: updated.workId,
          },
          type: "vault.file.visibility.changed",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return file.response();
  }

  async createPublicDerivativeTarget(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultDownloadTargetResponse> {
    const snapshot = await this.files.findById(workspaceId, fileId);
    if (
      !snapshot ||
      VaultFile.restore(snapshot).response().visibility !== "public" ||
      snapshot.status !== "available" ||
      !snapshot.derivativeObjectKey ||
      !snapshot.derivativeContentType ||
      !snapshot.derivativeSha256 ||
      !snapshot.derivativeSizeBytes
    ) {
      throw new DomainNotFoundError("공개된 Vault 파생본을 찾을 수 없습니다.");
    }
    const store = this.publicDerivativeStore;
    if (!store?.createDownloadTarget) {
      throw new DomainConflictError("공개 파생본 저장소가 구성되지 않았습니다.");
    }
    const inspection = await store.inspectAndHash(snapshot.derivativeObjectKey);
    if (
      inspection.contentType !== snapshot.derivativeContentType ||
      inspection.sha256 !== snapshot.derivativeSha256 ||
      inspection.sizeBytes !== snapshot.derivativeSizeBytes
    ) {
      throw new DomainConflictError("공개 파생본 무결성 검증에 실패했습니다.");
    }
    const expiresAt = new Date(
      this.dependencies.clock.now().getTime() + this.publicDownloadTtlMs,
    ).toISOString();
    return store.createDownloadTarget({
      contentType: snapshot.derivativeContentType,
      expiresAt,
      fileId,
      fileName: `${fileId}.webp`,
      objectKey: snapshot.derivativeObjectKey,
    });
  }

  async listFilesPage(input: {
    after?: { id: string; versionNumber: number };
    limit: number;
    workspaceId: string;
    workId: string;
  }): Promise<VaultFileResponse[]> {
    const work = await this.works.findById(input.workspaceId, input.workId);

    if (!work) {
      throw new DomainNotFoundError("작품을 찾을 수 없습니다.");
    }

    const files = await this.files.findPageByWork(input);
    return files.map((snapshot) => VaultFile.restore(snapshot).response());
  }

  async putDevelopmentObject(
    workspaceId: string,
    fileId: string,
    body: Uint8Array,
  ): Promise<void> {
    if (!this.objects.putObject) {
      throw new DomainNotFoundError(
        "직접 업로드 엔드포인트를 사용할 수 없습니다.",
      );
    }

    const snapshot = await this.files.findById(workspaceId, fileId);

    if (!snapshot) {
      throw new DomainNotFoundError("업로드 파일을 찾을 수 없습니다.");
    }

    if (!VaultFile.restore(snapshot).isPending()) {
      throw new DomainConflictError(
        "대기 중인 업로드 파일만 전송할 수 있습니다.",
      );
    }

    await this.objects.putObject({
      body,
      contentType: snapshot.contentType,
      objectKey: snapshot.objectKey,
    });
  }
}

function quarantineObjectKey(
  workspaceId: string,
  workId: string,
  fileId: string,
): string {
  return [
    "quarantine",
    encodeURIComponent(workspaceId),
    encodeURIComponent(workId),
    encodeURIComponent(fileId),
  ].join("/");
}
