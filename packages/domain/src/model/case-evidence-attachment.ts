import type {
  CaseEvidenceAttachmentFailureCode,
  CaseEvidenceAttachmentResponse,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { MalwareScanResult } from "../ports/malware-scanner.js";
import type { VaultFormatValidationResult } from "../ports/vault-format-validator.js";

export interface CaseEvidenceAttachmentSnapshot
  extends CaseEvidenceAttachmentResponse {
  evidenceObjectKey?: string;
  uploadObjectKey: string;
}

export interface CreateCaseEvidenceAttachmentInput {
  caseId: string;
  clientSha256: string;
  contentType: string;
  createdAt: string;
  createdBySubject: string;
  expectedSizeBytes: number;
  expiresAt: string;
  fileName: string;
  id: string;
  inboundResponseId?: string;
  note?: string;
  origin?: "provider_inbound" | "user_submitted";
  uploadObjectKey: string;
  versionNumber: number;
  workspaceId: string;
}

export interface CaseEvidenceAttachmentInspection {
  contentType: string;
  detectedContentType: string | null;
  sha256: string;
  sizeBytes: number;
}

export class CaseEvidenceAttachment {
  private constructor(
    private readonly state: CaseEvidenceAttachmentSnapshot,
  ) {}

  static create(
    input: CreateCaseEvidenceAttachmentInput,
  ): CaseEvidenceAttachment {
    const createdAt = timestamp(input.createdAt, "생성 시각");
    const expiresAt = timestamp(input.expiresAt, "업로드 만료 시각");
    const clientSha256 = input.clientSha256.trim().toLowerCase();

    if (new Date(expiresAt).getTime() <= new Date(createdAt).getTime()) {
      throw new DomainValidationError("업로드 만료 시각은 생성 시각 이후여야 합니다.");
    }
    if (!SHA256_PATTERN.test(clientSha256)) {
      throw new DomainValidationError("클라이언트 SHA-256이 올바르지 않습니다.");
    }
    if (
      !Number.isSafeInteger(input.expectedSizeBytes) ||
      input.expectedSizeBytes < 1
    ) {
      throw new DomainValidationError("첨부 파일 크기가 올바르지 않습니다.");
    }
    if (!Number.isSafeInteger(input.versionNumber) || input.versionNumber < 1) {
      throw new DomainValidationError("첨부 버전이 올바르지 않습니다.");
    }

    const origin = input.origin ?? "user_submitted";
    if (
      (origin === "provider_inbound") !== Boolean(input.inboundResponseId)
    ) {
      throw new DomainValidationError(
        "공급자 수신 첨부에는 수신 응답 연결이 필요합니다.",
      );
    }
    const state: CaseEvidenceAttachmentSnapshot = {
      caseId: requiredText(input.caseId, "사건 식별자", 200),
      clientSha256,
      contentType: contentType(input.contentType),
      createdAt,
      createdBySubject: requiredText(
        input.createdBySubject,
        "생성 주체",
        500,
      ),
      expectedSizeBytes: input.expectedSizeBytes,
      expiresAt,
      fileName: fileName(input.fileName),
      id: requiredText(input.id, "첨부 식별자", 200),
      ...(input.inboundResponseId
        ? {
            inboundResponseId: requiredText(
              input.inboundResponseId,
              "수신 응답 식별자",
              200,
            ),
          }
        : {}),
      origin,
      status: "pending_upload",
      updatedAt: createdAt,
      uploadObjectKey: requiredText(
        input.uploadObjectKey,
        "업로드 객체 키",
        2_000,
      ),
      versionNumber: input.versionNumber,
      workspaceId: requiredText(
        input.workspaceId,
        "작업공간 식별자",
        200,
      ),
    };
    const note = input.note?.trim();
    if (note) {
      if (note.length > 2_000) {
        throw new DomainValidationError("첨부 메모는 2,000자를 넘을 수 없습니다.");
      }
      state.note = note;
    }
    return new CaseEvidenceAttachment(state);
  }

  static restore(
    snapshot: CaseEvidenceAttachmentSnapshot,
  ): CaseEvidenceAttachment {
    return new CaseEvidenceAttachment(structuredClone(snapshot));
  }

  isPending(): boolean {
    return this.state.status === "pending_upload";
  }

  isQuarantined(): boolean {
    return this.state.status === "quarantined";
  }

  isVerified(): boolean {
    return this.state.status === "verified";
  }

  rejectIfExpired(now: Date): boolean {
    if (
      this.isPending() &&
      now.getTime() > new Date(this.state.expiresAt).getTime()
    ) {
      this.state.updatedAt = now.toISOString();
      this.reject("upload_expired");
      return true;
    }
    return false;
  }

  recordInspection(
    inspection: CaseEvidenceAttachmentInspection,
    now: Date,
  ): void {
    if (!this.isPending()) {
      return;
    }

    const receivedAt = now.toISOString();
    const actualContentType = contentType(inspection.contentType);
    const detectedContentType = inspection.detectedContentType
      ? contentType(inspection.detectedContentType)
      : null;
    const sha256 = inspection.sha256.trim().toLowerCase();

    if (!Number.isSafeInteger(inspection.sizeBytes) || inspection.sizeBytes < 0) {
      throw new DomainValidationError("저장된 첨부 크기가 올바르지 않습니다.");
    }
    if (!SHA256_PATTERN.test(sha256)) {
      throw new DomainValidationError("저장된 첨부 SHA-256이 올바르지 않습니다.");
    }

    this.state.actualSizeBytes = inspection.sizeBytes;
    this.state.receivedAt = receivedAt;
    this.state.sha256 = sha256;
    this.state.updatedAt = receivedAt;
    if (detectedContentType) {
      this.state.detectedContentType = detectedContentType;
    }

    if (inspection.sizeBytes !== this.state.expectedSizeBytes) {
      this.reject("size_mismatch");
    } else if (actualContentType !== this.state.contentType) {
      this.reject("content_type_mismatch");
    } else if (this.state.clientSha256 !== sha256) {
      this.reject("checksum_mismatch");
    } else if (!detectedContentType) {
      this.reject("file_signature_unrecognized");
    } else if (detectedContentType !== this.state.contentType) {
      this.reject("file_signature_mismatch");
    } else {
      this.state.status = "quarantined";
    }
  }

  recordMalwareScan(result: MalwareScanResult, now: Date): boolean {
    if (!this.isQuarantined()) {
      return false;
    }

    const completedAt = now.toISOString();
    this.state.malwareScanCompletedAt = completedAt;
    this.state.malwareScanner = requiredText(
      result.scanner,
      "악성 파일 검사기",
      100,
    );
    this.state.updatedAt = completedAt;

    if (result.verdict === "infected") {
      this.state.malwareThreatName = requiredText(
        result.threatName,
        "악성 파일 탐지명",
        255,
      );
      this.reject("malware_detected");
    } else {
      this.state.status = "verified";
    }
    return true;
  }

  recordFormatValidation(
    result: VaultFormatValidationResult,
    evidenceObjectKey: string | undefined,
    now: Date,
  ): boolean {
    if (!this.isVerified()) {
      return false;
    }

    const completedAt = now.toISOString();
    this.state.formatValidationCompletedAt = completedAt;
    this.state.formatValidator = requiredText(
      result.validator,
      "형식 검사기",
      100,
    );
    this.state.updatedAt = completedAt;

    if (result.verdict === "invalid") {
      this.reject(result.failureCode);
      return true;
    }

    const storedKey = requiredText(
      evidenceObjectKey ?? "",
      "불변 증거 객체 키",
      2_000,
    );
    if (!storedKey.startsWith("case-evidence/")) {
      throw new DomainValidationError(
        "불변 증거 객체 키는 case-evidence/ prefix를 사용해야 합니다.",
      );
    }
    this.state.evidenceObjectKey = storedKey;
    this.state.evidenceStoredAt = completedAt;
    this.state.status = "available";
    return true;
  }

  snapshot(): CaseEvidenceAttachmentSnapshot {
    return structuredClone(this.state);
  }

  response(): CaseEvidenceAttachmentResponse {
    const {
      evidenceObjectKey: _evidenceObjectKey,
      uploadObjectKey: _uploadObjectKey,
      ...response
    } = this.snapshot();
    return response;
  }

  private reject(code: CaseEvidenceAttachmentFailureCode): void {
    this.state.failureCode = code;
    this.state.status = "rejected";
  }
}

const SHA256_PATTERN = /^[a-f0-9]{64}$/u;

function fileName(value: string): string {
  const normalized = value.trim().replaceAll("\\", "/").split("/").at(-1)?.trim() ?? "";
  if (
    !normalized ||
    normalized.length > 255 ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new DomainValidationError("첨부 파일명이 올바르지 않습니다.");
  }
  return normalized;
}

function contentType(value: string): string {
  const normalized = value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (!normalized || normalized.length > 255) {
    throw new DomainValidationError("첨부 Content-Type이 올바르지 않습니다.");
  }
  return normalized;
}

function requiredText(value: string, field: string, maxLength: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return date.toISOString();
}
