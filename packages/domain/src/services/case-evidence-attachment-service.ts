import type {
  CaseEvidenceAttachmentResponse,
  CreateCaseEvidenceAttachmentRequest,
  CreateCaseEvidenceAttachmentDownloadResponse,
  CreateCaseEvidenceAttachmentResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  CaseEvidenceAttachment,
  type CaseEvidenceAttachmentSnapshot,
} from "../model/case-evidence-attachment.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseEvidenceAttachmentRepository } from "../ports/case-evidence-attachment-repository.js";
import type { ParsedCaseResponseInboundAttachment } from "../ports/case-response-inbound-email-parser.js";
import type { CaseRepository } from "../ports/case-repository.js";
import {
  VaultDownloadAuthorizationError,
  VaultObjectNotFoundError,
  type VaultObjectStore,
} from "../ports/vault-object-store.js";
import { detectVaultContentType } from "./vault-file-signature.js";

export interface CaseEvidenceAttachmentServiceOptions {
  allowedContentTypes?: readonly string[];
  downloadTtlMs?: number;
  maxFileSizeBytes?: number;
  uploadTtlMs?: number;
}

export interface OpenCaseEvidenceAttachmentDownload {
  attachment: CaseEvidenceAttachmentResponse;
  body: AsyncIterable<Uint8Array>;
}

export interface IngestCaseResponseInboundAttachmentInput
  extends ParsedCaseResponseInboundAttachment {
  attachmentId: string;
  caseId: string;
  inboundResponseId: string;
  provider: string;
}

type AvailableCaseEvidenceAttachmentSnapshot =
  CaseEvidenceAttachmentSnapshot & {
    actualSizeBytes: number;
    evidenceObjectKey: string;
    sha256: string;
    status: "available";
  };

const DEFAULT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export class CaseEvidenceAttachmentService {
  readonly maxFileSizeBytes: number;
  private readonly allowedContentTypes: ReadonlySet<string>;
  private readonly downloadTtlMs: number;
  private readonly uploadTtlMs: number;

  constructor(
    private readonly cases: CaseRepository,
    private readonly attachments: CaseEvidenceAttachmentRepository,
    private readonly objects: VaultObjectStore,
    private readonly dependencies: RightsCaseDependencies,
    options: CaseEvidenceAttachmentServiceOptions = {},
  ) {
    this.maxFileSizeBytes = options.maxFileSizeBytes ?? 25 * 1024 * 1024;
    this.downloadTtlMs = options.downloadTtlMs ?? 5 * 60_000;
    this.uploadTtlMs = options.uploadTtlMs ?? 15 * 60_000;
    this.allowedContentTypes = new Set(
      options.allowedContentTypes ?? DEFAULT_TYPES,
    );
    if (
      !Number.isSafeInteger(this.downloadTtlMs) ||
      this.downloadTtlMs < 1 ||
      this.downloadTtlMs > 15 * 60_000
    ) {
      throw new DomainValidationError(
        "사건 증거 다운로드 만료 시간은 1~900000밀리초여야 합니다.",
      );
    }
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

  async ingestInboundAttachment(
    workspaceId: string,
    input: IngestCaseResponseInboundAttachmentInput,
  ): Promise<CaseEvidenceAttachmentResponse> {
    const existing = await this.attachments.findById(
      workspaceId,
      input.attachmentId,
    );
    if (existing) {
      if (
        existing.origin !== "provider_inbound" ||
        existing.inboundResponseId !== input.inboundResponseId ||
        existing.clientSha256 !== input.sha256 ||
        existing.expectedSizeBytes !== input.sizeBytes
      ) {
        throw new DomainConflictError(
          "수신 메일 첨부의 멱등 식별자가 다른 파일과 충돌합니다.",
        );
      }
      return existing.status === "pending_upload"
        ? this.completeUpload(workspaceId, existing.id)
        : CaseEvidenceAttachment.restore(existing).response();
    }

    const rightsCase = await this.cases.findById(workspaceId, input.caseId);
    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }
    if (
      !Number.isSafeInteger(input.sizeBytes) ||
      input.sizeBytes < 1 ||
      input.sizeBytes > this.maxFileSizeBytes ||
      input.body.byteLength !== input.sizeBytes
    ) {
      throw new DomainValidationError(
        `수신 메일 첨부 크기는 1~${this.maxFileSizeBytes}바이트여야 합니다.`,
      );
    }
    if (!this.objects.storeObject) {
      throw new DomainConflictError(
        "수신 메일 첨부를 격리 저장할 수 없는 저장소입니다.",
      );
    }
    const contentType = input.contentType
      .split(";", 1)[0]
      ?.trim()
      .toLowerCase() || "application/octet-stream";
    const createdAt = this.dependencies.clock.now().toISOString();
    const expiresAt = new Date(
      new Date(createdAt).getTime() + this.uploadTtlMs,
    ).toISOString();
    const uploadObjectKey = [
      "case-evidence-quarantine",
      encodeURIComponent(workspaceId),
      encodeURIComponent(input.caseId),
      encodeURIComponent(input.attachmentId),
    ].join("/");
    const stored = await this.objects.storeObject({
      body: input.body,
      contentType,
      metadata: {
        "inbound-response-id": input.inboundResponseId,
        "provider-id": input.provider,
      },
      objectKey: uploadObjectKey,
    });
    if (stored.sha256 !== input.sha256 || stored.sizeBytes !== input.sizeBytes) {
      throw new DomainConflictError(
        "수신 메일 첨부 격리 저장 결과가 parser 무결성 정보와 일치하지 않습니다.",
      );
    }
    const event = createOutboxEvent(
      {
        aggregateId: input.attachmentId,
        aggregateType: "case_evidence_attachment",
        occurredAt: createdAt,
        payload: {
          caseId: input.caseId,
          inboundResponseId: input.inboundResponseId,
        },
        type: "case.evidence.attachment.created",
        workspaceId,
      },
      this.dependencies,
    );
    await this.attachments.createPending(
      {
        caseId: input.caseId,
        clientSha256: input.sha256,
        contentType,
        createdAt,
        createdBySubject: `case-response-provider:${input.provider}`,
        expectedSizeBytes: input.sizeBytes,
        expiresAt,
        fileName: input.fileName,
        id: input.attachmentId,
        inboundResponseId: input.inboundResponseId,
        note: "수신 메일 첨부",
        origin: "provider_inbound",
        uploadObjectKey,
        workspaceId,
      },
      [event],
    );
    return this.completeUpload(workspaceId, input.attachmentId);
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

  async createDownload(
    workspaceId: string,
    attachmentId: string,
  ): Promise<CreateCaseEvidenceAttachmentDownloadResponse> {
    const snapshot = await this.requireAvailableAttachment(
      workspaceId,
      attachmentId,
    );
    await this.verifyEvidenceObject(snapshot);
    if (!this.objects.createDownloadTarget) {
      throw new DomainConflictError(
        "사건 증거 다운로드 대상을 생성할 수 없는 저장소입니다.",
      );
    }
    const expiresAt = new Date(
      this.dependencies.clock.now().getTime() + this.downloadTtlMs,
    ).toISOString();

    try {
      const target = await this.objects.createDownloadTarget({
        contentType: snapshot.contentType,
        expiresAt,
        fileId: snapshot.id,
        fileName: snapshot.fileName,
        objectKey: snapshot.evidenceObjectKey,
      });
      return {
        attachment: CaseEvidenceAttachment.restore(snapshot).response(),
        target,
      };
    } catch (error) {
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError(
          "검증된 사건 증거 객체를 찾을 수 없습니다.",
        );
      }
      throw error;
    }
  }

  async openDownload(
    workspaceId: string,
    attachmentId: string,
    token: string,
  ): Promise<OpenCaseEvidenceAttachmentDownload> {
    const snapshot = await this.requireAvailableAttachment(
      workspaceId,
      attachmentId,
    );

    if (!this.objects.readDownloadTarget) {
      throw new DomainConflictError(
        "이 저장소의 사건 증거는 발급된 외부 다운로드 URL을 사용해야 합니다.",
      );
    }

    let body: AsyncIterable<Uint8Array>;
    try {
      body = await this.objects.readDownloadTarget({
        fileId: snapshot.id,
        now: this.dependencies.clock.now().toISOString(),
        objectKey: snapshot.evidenceObjectKey,
        token,
      });
    } catch (error) {
      if (error instanceof VaultDownloadAuthorizationError) {
        throw new DomainForbiddenError(
          "사건 증거 다운로드 승인이 만료되었거나 올바르지 않습니다.",
        );
      }
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError(
          "검증된 사건 증거 객체를 찾을 수 없습니다.",
        );
      }
      throw error;
    }
    await this.verifyEvidenceObject(snapshot);
    return {
      attachment: CaseEvidenceAttachment.restore(snapshot).response(),
      body,
    };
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

  private async requireAvailableAttachment(
    workspaceId: string,
    attachmentId: string,
  ): Promise<AvailableCaseEvidenceAttachmentSnapshot> {
    const snapshot = await this.attachments.findById(
      workspaceId,
      attachmentId,
    );
    if (!snapshot) {
      throw new DomainNotFoundError("사건 증거 첨부를 찾을 수 없습니다.");
    }
    if (
      snapshot.status !== "available" ||
      !snapshot.evidenceObjectKey ||
      !snapshot.sha256 ||
      snapshot.actualSizeBytes === undefined
    ) {
      throw new DomainConflictError(
        "검증 완료되어 사용 가능한 사건 증거만 다운로드할 수 있습니다.",
      );
    }
    return snapshot as AvailableCaseEvidenceAttachmentSnapshot;
  }

  private async verifyEvidenceObject(
    snapshot: AvailableCaseEvidenceAttachmentSnapshot,
  ): Promise<void> {
    let inspection;
    try {
      inspection = await this.objects.inspectAndHash(
        snapshot.evidenceObjectKey,
      );
    } catch (error) {
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError(
          "검증된 사건 증거 객체를 찾을 수 없습니다.",
        );
      }
      throw error;
    }
    const actualContentType = inspection.contentType
      .split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (
      inspection.sha256 !== snapshot.sha256 ||
      inspection.sizeBytes !== snapshot.actualSizeBytes ||
      actualContentType !== snapshot.contentType
    ) {
      throw new DomainConflictError(
        "검증된 사건 증거 객체의 무결성이 저장된 메타데이터와 일치하지 않습니다.",
      );
    }
  }
}
