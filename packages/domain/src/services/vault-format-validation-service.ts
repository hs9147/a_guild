import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  VaultFile,
  type VaultFileDependencies,
  type VaultFileSnapshot,
} from "../model/vault-file.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";
import type { VaultFormatValidator } from "../ports/vault-format-validator.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";

export class VaultFormatValidationService {
  constructor(
    private readonly files: VaultFileRepository,
    private readonly objects: VaultObjectStore,
    private readonly validators: readonly VaultFormatValidator[],
    private readonly dependencies: VaultFileDependencies,
  ) {}

  async validate(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileSnapshot> {
    const snapshot = await this.files.findById(workspaceId, fileId);

    if (!snapshot) {
      throw new DomainNotFoundError(
        "파일 형식 검사 대상을 찾을 수 없습니다.",
      );
    }

    const file = VaultFile.restore(snapshot);

    if (!file.isVerified()) {
      return file.snapshot();
    }

    const validator = this.validators.find(
      (candidate) =>
        candidate.contentType === snapshot.detectedContentType,
    );

    if (!validator) {
      throw new Error(
        `등록된 Vault 형식 검사기가 없습니다: ${snapshot.detectedContentType ?? "unknown"}`,
      );
    }

    const source = await this.objects.readObject(snapshot.objectKey);
    const result = await validator.validate(source);

    if (!file.recordFormatValidation(result, this.dependencies)) {
      return file.snapshot();
    }

    const updated = file.snapshot();

    if (!updated.formatValidationCompletedAt) {
      throw new Error("파일 형식 검사 완료 시각이 기록되지 않았습니다.");
    }

    const event = createOutboxEvent(
      {
        aggregateId: updated.id,
        aggregateType: "vault_file",
        occurredAt: updated.formatValidationCompletedAt,
        payload: {
          ...(updated.failureCode
            ? { failureCode: updated.failureCode }
            : {}),
          fileKind: updated.fileKind,
          formatValidator: updated.formatValidator,
          workId: updated.workId,
        },
        type:
          updated.status === "validated"
            ? "vault.file.validated"
            : "vault.file.rejected",
        workspaceId: updated.workspaceId,
      },
      this.dependencies,
    );

    await this.files.save(file, [event]);
    return updated;
  }
}
