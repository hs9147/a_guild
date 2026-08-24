import { createHash } from "node:crypto";

import type {
  LicenseSignatureEnvelopeResponse,
  LicenseSignatureWebhookRequest,
  LicenseSignatureWebhookResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import type { OutboxEvent } from "../events/outbox-event.js";
import { canonicalLicenseAcceptanceValue } from "../model/license-acceptance-session.js";
import { LicenseSignatureEnvelope } from "../model/license-signature-envelope.js";
import { License } from "../model/license.js";
import type { WorkDependencies } from "../model/work.js";
import type { LicenseDocumentService } from "./license-document-service.js";
import type {
  LicenseSignatureArtifactKind,
  LicenseSignatureArtifactStore,
  StoredLicenseSignatureArtifact,
} from "../ports/license-signature-artifact-store.js";
import type { LicenseSignatureEnvelopeRepository } from "../ports/license-signature-envelope-repository.js";
import {
  LicenseSignatureProviderError,
  type LicenseSignatureProvider,
} from "../ports/license-signature-provider.js";
import type { LicenseRepository } from "../ports/license-repository.js";

export interface ProcessLicenseSignatureWebhookCommand
  extends LicenseSignatureWebhookRequest {
  payloadSha256: string;
  provider: string;
}

export interface LicenseSignatureArtifactDownload {
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
  kind: LicenseSignatureArtifactKind;
  sha256: string;
  sizeBytes: number;
}

export class LicenseSignatureEnvelopeService {
  private readonly providerId: string;

  constructor(
    private readonly envelopes: LicenseSignatureEnvelopeRepository,
    private readonly licenses: LicenseRepository,
    private readonly documents: Pick<
      LicenseDocumentService,
      "create" | "renderForSignature"
    >,
    private readonly provider: LicenseSignatureProvider,
    private readonly artifacts: LicenseSignatureArtifactStore,
    private readonly dependencies: WorkDependencies,
  ) {
    this.providerId = requiredText(
      provider.providerId,
      "전자서명 공급자",
      100,
    );
  }

  async create(
    workspaceId: string,
    licenseId: string,
    createdBySubject: string,
  ): Promise<LicenseSignatureEnvelopeResponse> {
    const normalizedWorkspaceId = requiredText(
      workspaceId,
      "작업공간 식별자",
      200,
    );
    const normalizedLicenseId = requiredText(
      licenseId,
      "라이선스 식별자",
      200,
    );
    const normalizedSubject = requiredText(
      createdBySubject,
      "전자서명 봉투 생성 주체",
      500,
    );
    const license = await this.licenses.findById(
      normalizedWorkspaceId,
      normalizedLicenseId,
    );
    if (!license) throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    if (license.status !== "issued" && license.status !== "accepted") {
      throw new DomainConflictError(
        "발급되었거나 수락된 라이선스만 전자서명 봉투로 보낼 수 있습니다.",
      );
    }
    if (!license.buyerEmail) {
      throw new DomainConflictError(
        "구매자 이메일이 있는 라이선스만 전자서명 봉투로 보낼 수 있습니다.",
      );
    }
    const existing = await this.envelopes.findByLicenseRevision(
      normalizedWorkspaceId,
      normalizedLicenseId,
      license.revisionNumber,
    );
    if (existing) return existing;

    const document = await this.documents.create(
      normalizedWorkspaceId,
      normalizedLicenseId,
      normalizedSubject,
    );
    const documentBytes = await this.documents.renderForSignature(
      normalizedWorkspaceId,
      document.id,
    );
    const envelopeId = deterministicEnvelopeId(
      normalizedWorkspaceId,
      normalizedLicenseId,
      license.revisionNumber,
      this.providerId,
    );
    const sourceArtifact = await this.artifacts.store({
      archivedAt: this.dependencies.clock.now().toISOString(),
      bytes: documentBytes,
      contentType: "application/pdf",
      envelopeId,
      kind: "source_document",
      sha256: document.documentSha256,
      workspaceId: normalizedWorkspaceId,
    });
    const providerResult = await this.provider.createEnvelope({
      clientEnvelopeId: envelopeId,
      documentBytes,
      documentFileName:
        `license-${normalizedLicenseId}-r${license.revisionNumber}.pdf`,
      documentSha256: document.documentSha256,
      idempotencyKey: envelopeId,
      licenseDocumentId: document.id,
      licenseId: normalizedLicenseId,
      licenseRevisionNumber: license.revisionNumber,
      signerEmail: license.buyerEmail,
      signerName: license.buyerName,
      workspaceId: normalizedWorkspaceId,
    });
    const createdAt = this.dependencies.clock.now().toISOString();
    const envelope = LicenseSignatureEnvelope.create({
      createdAt,
      createdBySubject: normalizedSubject,
      id: envelopeId,
      licenseDocumentId: document.id,
      licenseId: normalizedLicenseId,
      licenseRevisionNumber: license.revisionNumber,
      provider: this.providerId,
      providerEnvelopeId: providerResult.providerEnvelopeId,
      signerEmail: license.buyerEmail,
      signerName: license.buyerName,
      sourceDocumentArchivedAt: sourceArtifact.archivedAt,
      sourceDocumentSha256: sourceArtifact.sha256,
      sourceDocumentSizeBytes: sourceArtifact.sizeBytes,
      status: providerResult.status,
      workspaceId: normalizedWorkspaceId,
    });
    const snapshot = envelope.snapshot();
    const saved = await this.envelopes.create(envelope, sourceArtifact, [
      createOutboxEvent(
        {
          aggregateId: normalizedLicenseId,
          aggregateType: "license",
          occurredAt: createdAt,
          payload: {
            envelopeId,
            licenseDocumentId: document.id,
            licenseRevisionNumber: license.revisionNumber,
            provider: this.providerId,
            sourceDocumentArchivedAt: sourceArtifact.archivedAt,
            sourceDocumentSha256: sourceArtifact.sha256,
            status: snapshot.status,
          },
          type: "license.signature.envelope.created",
          workspaceId: normalizedWorkspaceId,
        },
        this.dependencies,
      ),
    ]);
    if (
      !saved.created &&
      (saved.record.provider !== snapshot.provider ||
        saved.record.providerEnvelopeId !== snapshot.providerEnvelopeId ||
        saved.record.licenseDocumentId !== snapshot.licenseDocumentId)
    ) {
      throw new DomainConflictError(
        "전자서명 공급자의 멱등 봉투 결과가 기존 원장과 일치하지 않습니다.",
      );
    }
    return saved.record;
  }

  async get(workspaceId: string, envelopeId: string) {
    const record = await this.envelopes.findById(
      requiredText(workspaceId, "작업공간 식별자", 200),
      requiredText(envelopeId, "전자서명 봉투 식별자", 200),
    );
    if (!record) {
      throw new DomainNotFoundError("전자서명 봉투를 찾을 수 없습니다.");
    }
    return record;
  }

  async list(workspaceId: string, licenseId: string) {
    const normalizedWorkspaceId = requiredText(
      workspaceId,
      "작업공간 식별자",
      200,
    );
    const normalizedLicenseId = requiredText(
      licenseId,
      "라이선스 식별자",
      200,
    );
    if (
      !(await this.licenses.findById(
        normalizedWorkspaceId,
        normalizedLicenseId,
      ))
    ) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }
    return this.envelopes.findAllByLicense(
      normalizedWorkspaceId,
      normalizedLicenseId,
    );
  }

  async downloadArtifact(
    workspaceId: string,
    envelopeId: string,
    kind: LicenseSignatureArtifactKind,
    downloadedBySubject: string,
  ): Promise<LicenseSignatureArtifactDownload> {
    const envelope = await this.get(workspaceId, envelopeId);
    const subject = requiredText(
      downloadedBySubject,
      "전자서명 산출물 다운로드 주체",
      500,
    );
    const expected = artifactMetadata(envelope, kind);
    const artifact = await this.artifacts.read({
      contentType: expected.contentType,
      envelopeId: envelope.id,
      kind,
      sha256: expected.sha256,
      sizeBytes: expected.sizeBytes,
      workspaceId: envelope.workspaceId,
    });
    await this.envelopes.recordEvents(envelope.workspaceId, [
      createOutboxEvent(
        {
          aggregateId: envelope.licenseId,
          aggregateType: "license",
          payload: {
            artifactKind: kind,
            artifactSha256: artifact.sha256,
            downloadedBySubjectHash: createHash("sha256")
              .update(subject)
              .digest("hex"),
            envelopeId: envelope.id,
            licenseRevisionNumber: envelope.licenseRevisionNumber,
          },
          type: "license.signature.artifact.downloaded",
          workspaceId: envelope.workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return {
      bytes: artifact.bytes,
      contentType: artifact.contentType,
      fileName: artifactFileName(
        envelope.licenseId,
        envelope.licenseRevisionNumber,
        kind,
        artifact.contentType,
      ),
      kind,
      sha256: artifact.sha256,
      sizeBytes: artifact.sizeBytes,
    };
  }

  async processWebhook(
    command: ProcessLicenseSignatureWebhookCommand,
  ): Promise<LicenseSignatureWebhookResponse> {
    const workspaceId = requiredText(
      command.workspaceId,
      "작업공간 식별자",
      200,
    );
    const envelopeId = requiredText(
      command.envelopeId,
      "전자서명 봉투 식별자",
      200,
    );
    const provider = requiredText(command.provider, "전자서명 공급자", 100);
    if (provider !== this.providerId) {
      throw new DomainNotFoundError("전자서명 공급자를 찾을 수 없습니다.");
    }
    const payloadSha256 = sha256(
      command.payloadSha256,
      "전자서명 webhook payload SHA-256",
    );
    const providerEnvelopeId = requiredText(
      command.providerEnvelopeId,
      "공급자 봉투 식별자",
      500,
    );
    const receivedAt = this.dependencies.clock.now().toISOString();
    let completionArtifacts:
      | {
          certificate: StoredLicenseSignatureArtifact;
          completedDocument: StoredLicenseSignatureArtifact;
        }
      | undefined;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const stored = await this.envelopes.findById(workspaceId, envelopeId);
      if (!stored) {
        throw new DomainNotFoundError("전자서명 봉투를 찾을 수 없습니다.");
      }
      if (
        stored.provider !== provider ||
        stored.providerEnvelopeId !== providerEnvelopeId
      ) {
        throw new DomainNotFoundError("전자서명 봉투를 찾을 수 없습니다.");
      }
      if (
        command.status === "completed" &&
        shouldApplyCompletion(
          stored.status,
          stored.lastProviderEventAt,
          command.occurredAt,
        )
      ) {
        completionArtifacts ??= await this.archiveCompletionArtifacts({
          completionProofId: requiredText(
            command.completionProofId ?? "",
            "완료 증명 식별자",
            500,
          ),
          envelopeId,
          ...(command.completedDocumentSha256
            ? {
                expectedDocumentSha256: sha256(
                  command.completedDocumentSha256,
                  "완료 문서 SHA-256",
                ),
              }
            : {}),
          providerEnvelopeId,
          workspaceId,
        });
      }
      const envelope = LicenseSignatureEnvelope.restore(stored);
      const providerEvent = {
        ...command,
        ...(completionArtifacts
          ? {
              completedDocumentSha256:
                completionArtifacts.completedDocument.sha256,
              completedDocumentArchivedAt:
                completionArtifacts.completedDocument.archivedAt,
              completedDocumentSizeBytes:
                completionArtifacts.completedDocument.sizeBytes,
              completionCertificateArchivedAt:
                completionArtifacts.certificate.archivedAt,
              completionCertificateContentType:
                completionArtifacts.certificate.contentType,
              completionCertificateSha256:
                completionArtifacts.certificate.sha256,
              completionCertificateSizeBytes:
                completionArtifacts.certificate.sizeBytes,
            }
          : {}),
        receivedAt,
      };
      const applied = envelope.applyProviderEvent(providerEvent);
      const updated = envelope.snapshot();
      let license: License | undefined;
      let licenseTransitioned = false;
      const outboxEvents: OutboxEvent[] = [];

      if (applied) {
        outboxEvents.push(
          createOutboxEvent(
            {
              aggregateId: stored.licenseId,
              aggregateType: "license",
              occurredAt: receivedAt,
              payload: {
                envelopeId,
                fromStatus: stored.status,
                providerEventId: command.eventId,
                toStatus: updated.status,
              },
              type: "license.signature.envelope.status.changed",
              workspaceId,
            },
            this.dependencies,
          ),
        );
      }

      if (applied && updated.status === "completed") {
        const completedAt = updated.completedAt!;
        const licenseSnapshot = await this.licenses.findById(
          workspaceId,
          stored.licenseId,
        );
        if (
          !licenseSnapshot ||
          licenseSnapshot.revisionNumber !== stored.licenseRevisionNumber
        ) {
          throw new DomainConflictError(
            "전자서명 봉투의 라이선스 리비전이 현재 원장과 일치하지 않습니다.",
          );
        }
        if (
          licenseSnapshot.status === "issued" &&
          completedAt < licenseSnapshot.validUntil
        ) {
          license = License.restore(licenseSnapshot);
          license.changeStatus(
            {
              changedBySubject: `license-signature-envelope:${envelopeId}`,
              status: "accepted",
            },
            {
              clock: { now: () => new Date(completedAt) },
              ids: this.dependencies.ids,
            },
          );
          licenseTransitioned = true;
          outboxEvents.push(
            createOutboxEvent(
              {
                aggregateId: stored.licenseId,
                aggregateType: "license",
                occurredAt: completedAt,
                payload: {
                  fromStatus: "issued",
                  toStatus: "accepted",
                  workId: licenseSnapshot.workId,
                },
                type: "license.status.changed",
                workspaceId,
              },
              this.dependencies,
            ),
          );
        }
        outboxEvents.push(
          createOutboxEvent(
            {
              aggregateId: stored.licenseId,
              aggregateType: "license",
              occurredAt: completedAt,
              payload: {
                completedDocumentSha256:
                  updated.completedDocumentSha256,
                completedDocumentArchivedAt:
                  updated.completedDocumentArchivedAt,
                completionCertificateArchivedAt:
                  updated.completionCertificateArchivedAt,
                completionCertificateSha256:
                  updated.completionCertificateSha256,
                completionProofId: updated.completionProofId,
                envelopeId,
                licenseRevisionNumber: stored.licenseRevisionNumber,
                licenseTransitioned,
              },
              type: "license.signature.completed",
              workspaceId,
            },
            this.dependencies,
          ),
        );
      }

      const result = await this.envelopes.applyEvent({
        envelope,
        ...(completionArtifacts && applied && updated.status === "completed"
          ? { artifacts: completionArtifacts }
          : {}),
        event: {
          applied,
          envelopeId,
          id: this.dependencies.ids.next(),
          occurredAt: new Date(command.occurredAt).toISOString(),
          payloadSha256,
          provider,
          providerEventId: requiredText(
            command.eventId,
            "공급자 event 식별자",
            500,
          ),
          receivedAt,
          status: command.status,
          workspaceId,
        },
        events: outboxEvents,
        expectedUpdatedAt: stored.updatedAt,
        ...(license ? { license } : {}),
      });
      if (result.outcome === "concurrent") continue;
      return {
        duplicate: result.outcome === "duplicate",
        envelopeId: result.record.id,
        status: result.record.status,
      };
    }
    throw new DomainConflictError(
      "전자서명 webhook 동시 갱신을 완료하지 못했습니다.",
    );
  }

  private async archiveCompletionArtifacts(input: {
    completionProofId: string;
    envelopeId: string;
    expectedDocumentSha256?: string;
    providerEnvelopeId: string;
    workspaceId: string;
  }) {
    const fetched = await this.provider.fetchCompletionArtifacts({
      completionProofId: input.completionProofId,
      providerEnvelopeId: input.providerEnvelopeId,
    });
    if (
      fetched.completedDocument.contentType.toLowerCase() !==
        "application/pdf" ||
      !hasPdfMagic(fetched.completedDocument.bytes) ||
      fetched.completedDocument.bytes.byteLength > 20 * 1024 * 1024
    ) {
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_artifact",
        "전자서명 완료 문서가 유효한 PDF가 아닙니다.",
      );
    }
    if (
      !["application/json", "application/pdf"].includes(
        fetched.certificate.contentType.toLowerCase(),
      ) ||
      fetched.certificate.bytes.byteLength < 1 ||
      fetched.certificate.bytes.byteLength > 5 * 1024 * 1024
    ) {
      throw new LicenseSignatureProviderError(
        "invalid_signature_provider_artifact",
        "전자서명 완료 인증서 형식이 올바르지 않습니다.",
      );
    }
    const documentSha256 = digest(fetched.completedDocument.bytes);
    if (
      input.expectedDocumentSha256 &&
      documentSha256 !== input.expectedDocumentSha256
    ) {
      throw new LicenseSignatureProviderError(
        "signature_document_integrity_failed",
        "전자서명 완료 문서가 webhook SHA-256과 일치하지 않습니다.",
      );
    }
    const archivedAt = this.dependencies.clock.now().toISOString();
    const completedDocument = await this.artifacts.store({
      archivedAt,
      bytes: fetched.completedDocument.bytes,
      contentType: "application/pdf",
      envelopeId: input.envelopeId,
      kind: "completed_document",
      sha256: documentSha256,
      workspaceId: input.workspaceId,
    });
    const certificateSha256 = digest(fetched.certificate.bytes);
    const certificate = await this.artifacts.store({
      archivedAt,
      bytes: fetched.certificate.bytes,
      contentType: fetched.certificate.contentType.toLowerCase(),
      envelopeId: input.envelopeId,
      kind: "completion_certificate",
      sha256: certificateSha256,
      workspaceId: input.workspaceId,
    });
    return { certificate, completedDocument };
  }
}

function artifactMetadata(
  envelope: LicenseSignatureEnvelopeResponse,
  kind: LicenseSignatureArtifactKind,
): { contentType: string; sha256: string; sizeBytes: number } {
  if (kind === "source_document") {
    if (!envelope.sourceDocumentSha256 || !envelope.sourceDocumentSizeBytes) {
      throw new DomainConflictError("전자서명 원본 문서 보관 정보가 없습니다.");
    }
    return {
      contentType: "application/pdf",
      sha256: envelope.sourceDocumentSha256,
      sizeBytes: envelope.sourceDocumentSizeBytes,
    };
  }
  if (kind === "completed_document") {
    if (!envelope.completedDocumentSha256 || !envelope.completedDocumentSizeBytes) {
      throw new DomainConflictError("전자서명 완료 문서 보관 정보가 없습니다.");
    }
    return {
      contentType: "application/pdf",
      sha256: envelope.completedDocumentSha256,
      sizeBytes: envelope.completedDocumentSizeBytes,
    };
  }
  if (
    !envelope.completionCertificateSha256 ||
    !envelope.completionCertificateSizeBytes ||
    !envelope.completionCertificateContentType
  ) {
    throw new DomainConflictError("전자서명 완료 인증서 보관 정보가 없습니다.");
  }
  return {
    contentType: envelope.completionCertificateContentType,
    sha256: envelope.completionCertificateSha256,
    sizeBytes: envelope.completionCertificateSizeBytes,
  };
}

function artifactFileName(
  licenseId: string,
  revisionNumber: number,
  kind: LicenseSignatureArtifactKind,
  contentType: string,
): string {
  const safeLicenseId = licenseId.replace(/[^A-Za-z0-9._-]/gu, "_").slice(0, 120) || "license";
  const suffix = kind === "source_document"
    ? "signature-source.pdf"
    : kind === "completed_document"
      ? "signature-completed.pdf"
      : `signature-certificate.${contentType === "application/pdf" ? "pdf" : "json"}`;
  return `license-${safeLicenseId}-r${revisionNumber}-${suffix}`;
}

function shouldApplyCompletion(
  status: LicenseSignatureEnvelopeResponse["status"],
  lastProviderEventAt: string | undefined,
  occurredAt: string,
): boolean {
  if (["completed", "declined", "failed", "voided"].includes(status)) {
    return false;
  }
  const normalizedOccurredAt = new Date(occurredAt).toISOString();
  return !lastProviderEventAt || normalizedOccurredAt >= lastProviderEventAt;
}

function hasPdfMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 5 &&
    new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-"
  );
}

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function deterministicEnvelopeId(
  workspaceId: string,
  licenseId: string,
  revisionNumber: number,
  provider: string,
): string {
  const digest = createHash("sha256")
    .update(
      canonicalLicenseAcceptanceValue({
        licenseId,
        provider,
        revisionNumber,
        workspaceId,
      }),
    )
    .digest("hex");
  return `license-signature-${digest.slice(0, 40)}`;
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

function sha256(value: string, label: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
}
