import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { CaseEvidenceAttachment } from "../model/case-evidence-attachment.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseEvidenceAttachmentRepository } from "../ports/case-evidence-attachment-repository.js";
import type { VaultFormatValidator } from "../ports/vault-format-validator.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";

export class CaseEvidenceFormatValidationService {
  constructor(
    private readonly attachments: CaseEvidenceAttachmentRepository,
    private readonly objects: VaultObjectStore,
    private readonly validators: readonly VaultFormatValidator[],
    private readonly dependencies: RightsCaseDependencies,
  ) {}

  async validate(workspaceId: string, attachmentId: string) {
    const snapshot = await this.attachments.findById(
      workspaceId,
      attachmentId,
    );
    if (!snapshot) {
      throw new DomainNotFoundError("사건 증거 형식 검사 대상을 찾을 수 없습니다.");
    }
    const attachment = CaseEvidenceAttachment.restore(snapshot);
    if (!attachment.isVerified()) {
      return attachment.response();
    }

    const validator = this.validators.find(
      (item) => item.contentType === snapshot.detectedContentType,
    );
    if (!validator) {
      throw new Error(
        `등록된 사건 증거 형식 검사기가 없습니다: ${snapshot.detectedContentType ?? "unknown"}`,
      );
    }
    const source = await this.objects.readObject(snapshot.uploadObjectKey);
    const result = await validator.validate(source);
    let evidenceObjectKey: string | undefined;

    if (result.verdict === "valid") {
      if (!this.objects.copyObject || !snapshot.sha256) {
        throw new Error("사건 증거 불변 저장소가 구성되지 않았습니다.");
      }
      evidenceObjectKey = [
        "case-evidence",
        encodeURIComponent(snapshot.workspaceId),
        encodeURIComponent(snapshot.caseId),
        encodeURIComponent(snapshot.id),
        snapshot.sha256,
      ].join("/");
      await this.objects.copyObject({
        contentType: snapshot.detectedContentType ?? snapshot.contentType,
        destinationObjectKey: evidenceObjectKey,
        sha256: snapshot.sha256,
        sourceObjectKey: snapshot.uploadObjectKey,
      });
    }

    attachment.recordFormatValidation(
      result,
      evidenceObjectKey,
      this.dependencies.clock.now(),
    );
    const updated = attachment.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: updated.id,
        aggregateType: "case_evidence_attachment",
        occurredAt:
          updated.formatValidationCompletedAt ?? updated.updatedAt,
        payload: {
          caseId: updated.caseId,
          ...(updated.failureCode ? { failureCode: updated.failureCode } : {}),
          ...(updated.formatValidator
            ? { formatValidator: updated.formatValidator }
            : {}),
        },
        type:
          updated.status === "available"
            ? "case.evidence.attachment.available"
            : "case.evidence.attachment.rejected",
        workspaceId,
      },
      this.dependencies,
    );
    await this.attachments.save(attachment, [event]);
    return attachment.response();
  }
}
