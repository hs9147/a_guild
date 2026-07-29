import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  VaultFile,
  type VaultFileDependencies,
  type VaultFileSnapshot,
} from "../model/vault-file.js";
import type { VaultDerivativeTransformer } from "../ports/vault-derivative-transformer.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";

export class VaultPublicationService {
  constructor(
    private readonly files: VaultFileRepository,
    private readonly sourceObjects: VaultObjectStore,
    private readonly publicObjects: VaultObjectStore,
    private readonly transformers: readonly VaultDerivativeTransformer[],
    private readonly dependencies: VaultFileDependencies,
  ) {}

  async publish(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileSnapshot> {
    const snapshot = await this.files.findById(workspaceId, fileId);

    if (!snapshot) {
      throw new DomainNotFoundError(
        "공개 파생본 생성 대상을 찾을 수 없습니다.",
      );
    }

    const file = VaultFile.restore(snapshot);

    if (
      file.isAvailable() ||
      !file.isValidated() ||
      snapshot.fileKind !== "source"
    ) {
      return file.snapshot();
    }

    if (!snapshot.sha256 || !snapshot.detectedContentType) {
      throw new Error(
        "검증된 source의 SHA-256 또는 MIME 기록이 없습니다.",
      );
    }

    if (!snapshot.sourceStoredAt) {
      if (!this.sourceObjects.copyObject) {
        throw new Error("source 불변 저장소가 구성되지 않았습니다.");
      }

      const immutableKey = sourceObjectKey(snapshot);
      await this.sourceObjects.copyObject({
        contentType: snapshot.detectedContentType,
        destinationObjectKey: immutableKey,
        sha256: snapshot.sha256,
        sourceObjectKey: snapshot.objectKey,
      });
      file.recordSourceStorage(immutableKey, this.dependencies);
      await this.files.save(file);
    }

    const storedSource = file.snapshot();
    const sourceSha256 = storedSource.sha256;

    if (!sourceSha256) {
      throw new Error("불변 source의 SHA-256 기록이 없습니다.");
    }

    const transformer = this.transformers.find((candidate) =>
      candidate.supports(storedSource.detectedContentType ?? ""),
    );

    if (!transformer) {
      return storedSource;
    }

    if (!this.publicObjects.storeObject) {
      throw new Error("공개 파생본 저장소가 구성되지 않았습니다.");
    }

    const source = await this.sourceObjects.readObject(
      storedSource.objectKey,
    );
    const derivative = await transformer.transform(
      storedSource.detectedContentType ?? "",
      source,
    );

    if (!derivative) {
      return storedSource;
    }

    const objectKey = derivativeObjectKey(storedSource);
    const stored = await this.publicObjects.storeObject({
      body: derivative.body,
      contentType: derivative.contentType,
      metadata: {
        "source-file-id": storedSource.id,
        "source-sha256": sourceSha256,
      },
      objectKey,
    });

    file.recordDerivative(
      {
        contentType: derivative.contentType,
        height: derivative.height,
        objectKey,
        processor: derivative.processor,
        sha256: stored.sha256,
        sizeBytes: stored.sizeBytes,
        width: derivative.width,
      },
      this.dependencies,
    );
    const updated = file.snapshot();

    if (!updated.derivativeCreatedAt) {
      throw new Error("공개 파생본 생성 시각이 기록되지 않았습니다.");
    }

    const event = createOutboxEvent(
      {
        aggregateId: updated.id,
        aggregateType: "vault_file",
        occurredAt: updated.derivativeCreatedAt,
        payload: {
          derivativeContentType: updated.derivativeContentType,
          derivativeProcessor: updated.derivativeProcessor,
          fileKind: updated.fileKind,
          workId: updated.workId,
        },
        type: "vault.file.available",
        workspaceId: updated.workspaceId,
      },
      this.dependencies,
    );
    await this.files.save(file, [event]);
    return updated;
  }
}

function sourceObjectKey(snapshot: VaultFileSnapshot): string {
  return [
    "source",
    encodeURIComponent(snapshot.workspaceId),
    encodeURIComponent(snapshot.workId),
    encodeURIComponent(snapshot.id),
    snapshot.sha256,
  ].join("/");
}

function derivativeObjectKey(snapshot: VaultFileSnapshot): string {
  return [
    "public",
    encodeURIComponent(snapshot.workspaceId),
    encodeURIComponent(snapshot.workId),
    encodeURIComponent(snapshot.id),
    "monitoring-v1.webp",
  ].join("/");
}
