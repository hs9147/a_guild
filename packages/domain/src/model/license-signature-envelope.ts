import type {
  LicenseSignatureEnvelopeResponse,
  LicenseSignatureWebhookRequest,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";

export type LicenseSignatureEnvelopeSnapshot =
  LicenseSignatureEnvelopeResponse;

export interface CreateLicenseSignatureEnvelopeInput {
  createdAt: string;
  createdBySubject: string;
  id: string;
  licenseDocumentId: string;
  licenseId: string;
  licenseRevisionNumber: number;
  provider: string;
  providerEnvelopeId: string;
  signerEmail: string;
  signerName: string;
  sourceDocumentArchivedAt: string;
  sourceDocumentSha256: string;
  sourceDocumentSizeBytes: number;
  status: "pending" | "sent";
  workspaceId: string;
}

export interface ApplyLicenseSignatureProviderEventInput
  extends LicenseSignatureWebhookRequest {
  completedDocumentArchivedAt?: string;
  completedDocumentSizeBytes?: number;
  completionCertificateArchivedAt?: string;
  completionCertificateContentType?: string;
  completionCertificateSha256?: string;
  completionCertificateSizeBytes?: number;
  receivedAt: string;
}

const TERMINAL_STATUSES = new Set([
  "completed",
  "declined",
  "failed",
  "voided",
]);
const ALL_STATUSES = new Set([
  "completed",
  "declined",
  "failed",
  "pending",
  "sent",
  "voided",
]);

export class LicenseSignatureEnvelope {
  private constructor(private readonly state: LicenseSignatureEnvelopeSnapshot) {}

  static create(
    input: CreateLicenseSignatureEnvelopeInput,
  ): LicenseSignatureEnvelope {
    const createdAt = timestamp(input.createdAt, "전자서명 봉투 생성 시각");
    const snapshot: LicenseSignatureEnvelopeSnapshot = {
      createdAt,
      createdBySubject: requiredText(
        input.createdBySubject,
        "전자서명 봉투 생성 주체",
        500,
      ),
      id: requiredText(input.id, "전자서명 봉투 식별자", 200),
      licenseDocumentId: requiredText(
        input.licenseDocumentId,
        "라이선스 문서 식별자",
        200,
      ),
      licenseId: requiredText(input.licenseId, "라이선스 식별자", 200),
      licenseRevisionNumber: positiveInteger(
        input.licenseRevisionNumber,
        "라이선스 리비전",
      ),
      provider: requiredText(input.provider, "전자서명 공급자", 100),
      providerEnvelopeId: requiredText(
        input.providerEnvelopeId,
        "공급자 봉투 식별자",
        500,
      ),
      signerEmail: email(input.signerEmail),
      signerName: requiredText(input.signerName, "서명자 이름", 200),
      sourceDocumentArchivedAt: timestamp(
        input.sourceDocumentArchivedAt,
        "원본 서명 문서 보관 시각",
      ),
      sourceDocumentSha256: sha256(
        input.sourceDocumentSha256,
        "원본 서명 문서 SHA-256",
      ),
      sourceDocumentSizeBytes: positiveInteger(
        input.sourceDocumentSizeBytes,
        "원본 서명 문서 크기",
      ),
      status: input.status,
      updatedAt: createdAt,
      workspaceId: requiredText(
        input.workspaceId,
        "작업공간 식별자",
        200,
      ),
      ...(input.status === "sent" ? { sentAt: createdAt } : {}),
    };
    assertState(snapshot);
    return new LicenseSignatureEnvelope(snapshot);
  }

  static restore(
    snapshot: LicenseSignatureEnvelopeSnapshot,
  ): LicenseSignatureEnvelope {
    const restored = structuredClone(snapshot);
    assertState(restored);
    return new LicenseSignatureEnvelope(restored);
  }

  applyProviderEvent(
    input: ApplyLicenseSignatureProviderEventInput,
  ): boolean {
    const eventId = requiredText(input.eventId, "공급자 event 식별자", 500);
    const occurredAt = timestamp(input.occurredAt, "공급자 event 시각");
    const receivedAt = timestamp(input.receivedAt, "공급자 event 수신 시각");
    if (TERMINAL_STATUSES.has(this.state.status)) return false;
    if (
      this.state.lastProviderEventAt &&
      occurredAt < this.state.lastProviderEventAt
    ) {
      return false;
    }
    if (input.status === this.state.status) return false;
    this.clearTerminalFields();
    if (input.status === "sent") {
      this.state.sentAt = this.state.sentAt ?? occurredAt;
    } else if (input.status === "completed") {
      const signerEmail = email(input.signerEmail ?? "");
      if (signerEmail !== this.state.signerEmail) {
        throw new DomainValidationError(
          "전자서명 완료 서명자 이메일이 봉투와 일치하지 않습니다.",
        );
      }
      this.state.completedSignerEmail = signerEmail;
      this.state.completedSignerName = requiredText(
        input.signerName ?? "",
        "완료 서명자 이름",
        200,
      );
      this.state.completedAt = occurredAt;
      this.state.completedDocumentSha256 = sha256(
        input.completedDocumentSha256 ?? "",
        "완료 문서 SHA-256",
      );
      this.state.completedDocumentArchivedAt = timestamp(
        input.completedDocumentArchivedAt ?? "",
        "완료 문서 보관 시각",
      );
      this.state.completedDocumentSizeBytes = positiveInteger(
        input.completedDocumentSizeBytes ?? 0,
        "완료 문서 크기",
      );
      this.state.completionCertificateArchivedAt = timestamp(
        input.completionCertificateArchivedAt ?? "",
        "완료 인증서 보관 시각",
      );
      this.state.completionCertificateContentType = contentType(
        input.completionCertificateContentType ?? "",
      );
      this.state.completionCertificateSha256 = sha256(
        input.completionCertificateSha256 ?? "",
        "완료 인증서 SHA-256",
      );
      this.state.completionCertificateSizeBytes = positiveInteger(
        input.completionCertificateSizeBytes ?? 0,
        "완료 인증서 크기",
      );
      this.state.completionProofId = requiredText(
        input.completionProofId ?? "",
        "완료 증명 식별자",
        500,
      );
    } else if (input.status === "declined") {
      this.state.declinedAt = occurredAt;
      const reason = optionalText(input.declineReason, 2_000);
      if (reason) this.state.declineReason = reason;
    } else if (input.status === "failed") {
      this.state.failedAt = occurredAt;
      this.state.failureCode = errorCode(input.failureCode ?? "");
    } else if (input.status === "voided") {
      this.state.voidedAt = occurredAt;
    }

    this.state.status = input.status;
    this.state.lastProviderEventAt = occurredAt;
    this.state.lastProviderEventId = eventId;
    this.state.updatedAt = receivedAt;
    assertState(this.state);
    return true;
  }

  snapshot(): LicenseSignatureEnvelopeSnapshot {
    return structuredClone(this.state);
  }

  private clearTerminalFields(): void {
    delete this.state.completedAt;
    delete this.state.completedDocumentArchivedAt;
    delete this.state.completedDocumentSha256;
    delete this.state.completedDocumentSizeBytes;
    delete this.state.completedSignerEmail;
    delete this.state.completedSignerName;
    delete this.state.completionProofId;
    delete this.state.completionCertificateArchivedAt;
    delete this.state.completionCertificateContentType;
    delete this.state.completionCertificateSha256;
    delete this.state.completionCertificateSizeBytes;
    delete this.state.declinedAt;
    delete this.state.declineReason;
    delete this.state.failedAt;
    delete this.state.failureCode;
    delete this.state.voidedAt;
  }
}

function assertState(snapshot: LicenseSignatureEnvelopeSnapshot): void {
  timestamp(snapshot.createdAt, "전자서명 봉투 생성 시각");
  timestamp(snapshot.updatedAt, "전자서명 봉투 변경 시각");
  requiredText(snapshot.id, "전자서명 봉투 식별자", 200);
  requiredText(snapshot.workspaceId, "작업공간 식별자", 200);
  requiredText(snapshot.licenseId, "라이선스 식별자", 200);
  requiredText(snapshot.licenseDocumentId, "라이선스 문서 식별자", 200);
  positiveInteger(snapshot.licenseRevisionNumber, "라이선스 리비전");
  requiredText(snapshot.provider, "전자서명 공급자", 100);
  requiredText(snapshot.providerEnvelopeId, "공급자 봉투 식별자", 500);
  email(snapshot.signerEmail);
  requiredText(snapshot.signerName, "서명자 이름", 200);
  requiredText(snapshot.createdBySubject, "전자서명 봉투 생성 주체", 500);
  assertSourceArchive(snapshot);
  if (!ALL_STATUSES.has(snapshot.status)) {
    throw new DomainValidationError("전자서명 봉투 상태가 올바르지 않습니다.");
  }
  if (snapshot.updatedAt < snapshot.createdAt) {
    throw new DomainValidationError(
      "전자서명 봉투 변경 시각이 생성 시각보다 빠릅니다.",
    );
  }
  if (
    Boolean(snapshot.lastProviderEventAt) !==
    Boolean(snapshot.lastProviderEventId)
  ) {
    throw new DomainValidationError(
      "전자서명 공급자 event 감사 정보가 완전하지 않습니다.",
    );
  }
  if (snapshot.lastProviderEventAt) {
    const lastProviderEventAt = timestamp(
      snapshot.lastProviderEventAt,
      "마지막 공급자 event 시각",
    );
    if (lastProviderEventAt < snapshot.createdAt) invalidStatusShape();
    requiredText(
      snapshot.lastProviderEventId ?? "",
      "마지막 공급자 event 식별자",
      500,
    );
  }

  const terminalFields = [
    snapshot.completedAt,
    snapshot.completedDocumentSha256,
    snapshot.completedSignerEmail,
    snapshot.completedSignerName,
    snapshot.completionProofId,
    snapshot.declinedAt,
    snapshot.declineReason,
    snapshot.failedAt,
    snapshot.failureCode,
    snapshot.voidedAt,
  ].filter((value) => value !== undefined);
  if (snapshot.status === "completed") {
    const completedAt = timestamp(
      snapshot.completedAt ?? "",
      "전자서명 완료 시각",
    );
    if (completedAt < snapshot.createdAt) invalidStatusShape();
    sha256(snapshot.completedDocumentSha256 ?? "", "완료 문서 SHA-256");
    if (email(snapshot.completedSignerEmail ?? "") !== snapshot.signerEmail) {
      invalidStatusShape();
    }
    requiredText(snapshot.completedSignerName ?? "", "완료 서명자 이름", 200);
    requiredText(snapshot.completionProofId ?? "", "완료 증명 식별자", 500);
    if (terminalFields.length !== 5) invalidStatusShape();
    assertCompletionArchive(snapshot, snapshot.createdAt);
  } else if (snapshot.status === "declined") {
    if (
      timestamp(snapshot.declinedAt ?? "", "전자서명 거절 시각") <
      snapshot.createdAt
    ) {
      invalidStatusShape();
    }
    if (terminalFields.length !== (snapshot.declineReason ? 2 : 1)) {
      invalidStatusShape();
    }
  } else if (snapshot.status === "failed") {
    if (
      timestamp(snapshot.failedAt ?? "", "전자서명 실패 시각") <
      snapshot.createdAt
    ) {
      invalidStatusShape();
    }
    errorCode(snapshot.failureCode ?? "");
    if (terminalFields.length !== 2) invalidStatusShape();
  } else if (snapshot.status === "voided") {
    if (
      timestamp(snapshot.voidedAt ?? "", "전자서명 무효화 시각") <
      snapshot.createdAt
    ) {
      invalidStatusShape();
    }
    if (terminalFields.length !== 1) invalidStatusShape();
  } else if (terminalFields.length > 0) {
    invalidStatusShape();
  }
  if (snapshot.status !== "completed" && hasCompletionArchive(snapshot)) {
    invalidStatusShape();
  }
}

function assertSourceArchive(
  snapshot: LicenseSignatureEnvelopeSnapshot,
): void {
  const fields = [
    snapshot.sourceDocumentArchivedAt,
    snapshot.sourceDocumentSha256,
    snapshot.sourceDocumentSizeBytes,
  ];
  if (fields.every((value) => value === undefined)) return;
  if (fields.some((value) => value === undefined)) invalidStatusShape();
  const archivedAt = timestamp(
    snapshot.sourceDocumentArchivedAt!,
    "원본 서명 문서 보관 시각",
  );
  if (archivedAt > snapshot.createdAt) invalidStatusShape();
  sha256(snapshot.sourceDocumentSha256!, "원본 서명 문서 SHA-256");
  positiveInteger(snapshot.sourceDocumentSizeBytes!, "원본 서명 문서 크기");
}

function assertCompletionArchive(
  snapshot: LicenseSignatureEnvelopeSnapshot,
  createdAt: string,
): void {
  const fields = [
    snapshot.completedDocumentArchivedAt,
    snapshot.completedDocumentSizeBytes,
    snapshot.completionCertificateArchivedAt,
    snapshot.completionCertificateContentType,
    snapshot.completionCertificateSha256,
    snapshot.completionCertificateSizeBytes,
  ];
  if (fields.every((value) => value === undefined)) return;
  if (fields.some((value) => value === undefined)) invalidStatusShape();
  const documentArchivedAt = timestamp(
    snapshot.completedDocumentArchivedAt!,
    "완료 문서 보관 시각",
  );
  const certificateArchivedAt = timestamp(
    snapshot.completionCertificateArchivedAt!,
    "완료 인증서 보관 시각",
  );
  if (
    documentArchivedAt < createdAt ||
    certificateArchivedAt < createdAt
  ) {
    invalidStatusShape();
  }
  positiveInteger(snapshot.completedDocumentSizeBytes!, "완료 문서 크기");
  contentType(snapshot.completionCertificateContentType!);
  sha256(snapshot.completionCertificateSha256!, "완료 인증서 SHA-256");
  positiveInteger(snapshot.completionCertificateSizeBytes!, "완료 인증서 크기");
}

function hasCompletionArchive(
  snapshot: LicenseSignatureEnvelopeSnapshot,
): boolean {
  return [
    snapshot.completedDocumentArchivedAt,
    snapshot.completedDocumentSizeBytes,
    snapshot.completionCertificateArchivedAt,
    snapshot.completionCertificateContentType,
    snapshot.completionCertificateSha256,
    snapshot.completionCertificateSizeBytes,
  ].some((value) => value !== undefined);
}

function invalidStatusShape(): never {
  throw new DomainValidationError(
    "전자서명 봉투 상태별 완료 정보가 올바르지 않습니다.",
  );
}

function requiredText(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximum ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function optionalText(value: string | undefined, maximum: number) {
  if (value === undefined) return undefined;
  return requiredText(value, "전자서명 event 설명", maximum);
}

function email(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)
  ) {
    throw new DomainValidationError("전자서명 서명자 이메일이 올바르지 않습니다.");
  }
  return normalized;
}

function contentType(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length > 200 ||
    !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u.test(
      normalized,
    )
  ) {
    throw new DomainValidationError(
      "전자서명 완료 인증서 Content-Type이 올바르지 않습니다.",
    );
  }
  return normalized;
}

function sha256(value: string, label: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
}

function errorCode(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{1,100}$/u.test(normalized)) {
    throw new DomainValidationError("전자서명 실패 코드가 올바르지 않습니다.");
  }
  return normalized;
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return value;
}

function timestamp(value: string, label: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return parsed.toISOString();
}
