import type {
  CaseEvidenceAttachmentResponse,
  CreateCaseEvidenceAttachmentRequest,
  CreateCaseEvidenceAttachmentResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { CaseEvidenceAttachment } from "../model/case-evidence-attachment.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseEvidenceAttachmentRepository } from "../ports/case-evidence-attachment-repository.js";
import type { CaseRepository } from "../ports/case-repository.js";
import {
  VaultObjectNotFoundError,
  type VaultObjectStore,
} from "../ports/vault-object-store.js";
import { detectVaultContentType } from "./vault-file-signature.js";

export interface CaseEvidenceAttachmentServiceOptions {
  allowedContentTypes?: readonly string[];
  maxFileSizeBytes?: number;
  uploadTtlMs?: number;
}

const DEFAULT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export class CaseEvidenceAttachmentService {
  readonly maxFileSizeBytes: number;
  private readonly allowedContentTypes: ReadonlySet<string>;
  private readonly uploadTtlMs: number;

  constructor(
    private readonly cases: CaseRepository,
    private readonly attachments: CaseEvidenceAttachmentRepository,
    private readonly objects: VaultObjectStore,
    private readonly dependencies: RightsCaseDependencies,
    options: CaseEvidenceAttachmentServiceOptions = {},
  ) {
    this.maxFileSizeBytes = options.maxFileSizeBytes ?? 25 * 1024 * 1024;
    this.uploadTtlMs = options.uploadTtlMs ?? 15 * 60_000;
    this.allowedContentTypes = new Set(
      options.allowedContentTypes ?? DEFAULT_TYPES,
    );
  }

  async createUpload(
    workspaceId: string,
    caseId: string,
    createdBySubject: string,
    request: CreateCaseEvidenceAttachmentRequest,
  ): Promise<CreateCaseEvidenceAttachmentResponse> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);
    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const normalizedContentType = request.contentType
      .split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (
      !normalizedContentType ||
      !this.allowedContentTypes.has(normalizedContentType)
    ) {
      throw new DomainValidationError(
        "사건 증거는 PDF·JPEG·PNG·WebP만 업로드할 수 있습니다.",
      );
    }
    if (
      !Number.isSafeInteger(request.sizeBytes) ||
      request.sizeBytes < 1 ||
      request.sizeBytes > this.maxFileSizeBytes
    ) {
      throw new DomainValidationError(
        `사건 증거 크기는 1~${this.maxFileSizeBytes}바이트여야 합니다.`,
      );
    }

    const id = this.dependencies.ids.next();
    const createdAt = this.dependencies.clock.now().toISOString();
    const expiresAt = new Date(
      new Date(createdAt).getTime() + this.uploadTtlMs,
    ).toISOString();
    const uploadObjectKey = [
      "case-evidence-quarantine",
      encodeURIComponent(workspaceId),
      encodeURIComponent(caseId),
      encodeURIComponent(id),
    ].join("/");
    const event = createOutboxEvent(
      {
        aggregateId: id,
        aggregateType: "case_evidence_attachment",
        occurredAt: createdAt,
        payload: { caseId },
        type: "case.evidence.attachment.created",
        workspaceId,
      },
      this.dependencies,
    );
    const snapshot = await this.attachments.createPending(
      {
        caseId,
        clientSha256: request.clientSha256,
        contentType: normalizedContentType,
        createdAt,
        createdBySubject,
        expectedSizeBytes: request.sizeBytes,
        expiresAt,
        fileName: request.fileName,
        id,
        ...(request.note ? { note: request.note } : {}),
        uploadObjectKey,
        workspaceId,
      },
      [event],
    );
    const target = await this.objects.createUploadTarget({
      clientSha256: snapshot.clientSha256,
      contentType: snapshot.contentType,
      expiresAt: snapshot.expiresAt,
      fileId: snapshot.id,
      objectKey: snapshot.uploadObjectKey,
      sizeBytes: snapshot.expectedSizeBytes,
    });
    return {
      attachment: CaseEvidenceAttachment.restore(snapshot).response(),
      target,
    };
  }

  async completeUpload(
    workspaceId: string,
    attachmentId: string,
  ): Promise<CaseEvidenceAttachmentResponse> {
    const snapshot = await this.attachments.findById(
      workspaceId,
      attachmentId,
    );
    if (!snapshot) {
      throw new DomainNotFoundError("사건 증거 첨부를 찾을 수 없습니다.");
    }
    const attachment = CaseEvidenceAttachment.restore(snapshot);
    if (!attachment.isPending()) {
      return attachment.response();
    }

    if (attachment.rejectIfExpired(this.dependencies.clock.now())) {
      await this.saveInspectionResult(attachment);
      return attachment.response();
    }

    let inspection;
    try {
      inspection = await this.objects.inspectAndHash(snapshot.uploadObjectKey);
    } catch (error) {
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError(
          "업로드된 사건 증거 객체를 아직 찾을 수 없습니다.",
        );
      }
      throw error;
    }
    attachment.recordInspection(
      {
        contentType: inspection.contentType,
        detectedContentType: detectVaultContentType(inspection.headBytes),
        sha256: inspection.sha256,
        sizeBytes: inspection.sizeBytes,
      },
      this.dependencies.clock.now(),
    );
    await this.saveInspectionResult(attachment);
    return attachment.response();
  }

  async list(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseEvidenceAttachmentResponse[]> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);
    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }
    const snapshots = await this.attachments.findAllByCase(
      workspaceId,
      caseId,
    );
    return snapshots.map((item) =>
      CaseEvidenceAttachment.restore(item).response(),
    );
  }

  async putDevelopmentObject(
    workspaceId: string,
    attachmentId: string,
    body: Uint8Array,
  ): Promise<void> {
    if (!this.objects.putObject) {
      throw new DomainNotFoundError(
        "사건 증거 직접 업로드 엔드포인트를 사용할 수 없습니다.",
      );
    }
    const snapshot = await this.attachments.findById(
      workspaceId,
      attachmentId,
    );
    if (!snapshot) {
      throw new DomainNotFoundError("사건 증거 첨부를 찾을 수 없습니다.");
    }
    if (!CaseEvidenceAttachment.restore(snapshot).isPending()) {
      throw new DomainConflictError(
        "대기 중인 사건 증거만 업로드할 수 있습니다.",
      );
    }
    await this.objects.putObject({
      body,
      contentType: snapshot.contentType,
      objectKey: snapshot.uploadObjectKey,
    });
  }

  private async saveInspectionResult(
    attachment: CaseEvidenceAttachment,
  ): Promise<void> {
    const snapshot = attachment.snapshot();
    const occurredAt = snapshot.receivedAt ?? snapshot.updatedAt;
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "case_evidence_attachment",
        occurredAt,
        payload: {
          caseId: snapshot.caseId,
          ...(snapshot.failureCode
            ? { failureCode: snapshot.failureCode }
            : {}),
        },
        type:
          snapshot.status === "quarantined"
            ? "case.evidence.attachment.quarantined"
            : "case.evidence.attachment.rejected",
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );
    await this.attachments.save(attachment, [event]);
  }
}
