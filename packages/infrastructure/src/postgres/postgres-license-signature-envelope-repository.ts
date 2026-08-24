import type {
  LicenseSignatureEnvelopeResponse,
  LicenseSignatureEnvelopeStatus,
} from "@artist-guild/contracts";
import {
  DomainConflictError,
  type ApplyLicenseSignatureEnvelopeEventInput,
  type ApplyLicenseSignatureEnvelopeEventResult,
  type CreateLicenseSignatureEnvelopeResult,
  type LicenseSignatureEnvelope,
  type LicenseSignatureEnvelopeRepository,
  type LicenseSignatureEnvelopeSnapshot,
  type OutboxEvent,
  type StoredLicenseSignatureArtifact,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface LicenseSignatureEnvelopeRow extends QueryResultRow {
  completed_at: Date | null | string;
  completed_document_archived_at: Date | null | string;
  completed_document_object_key: null | string;
  completed_document_sha256: null | string;
  completed_document_size_bytes: null | number | string;
  completed_signer_email: null | string;
  completed_signer_name: null | string;
  completion_proof_id: null | string;
  completion_certificate_archived_at: Date | null | string;
  completion_certificate_content_type: null | string;
  completion_certificate_object_key: null | string;
  completion_certificate_sha256: null | string;
  completion_certificate_size_bytes: null | number | string;
  created_at: Date | string;
  created_by_subject: string;
  declined_at: Date | null | string;
  decline_reason: null | string;
  failed_at: Date | null | string;
  failure_code: null | string;
  id: string;
  last_provider_event_at: Date | null | string;
  last_provider_event_id: null | string;
  license_document_id: string;
  license_id: string;
  license_revision_number: number;
  provider: string;
  provider_envelope_id: string;
  sent_at: Date | null | string;
  signer_email: string;
  signer_name: string;
  source_document_archived_at: Date | null | string;
  source_document_object_key: null | string;
  source_document_sha256: null | string;
  source_document_size_bytes: null | number | string;
  status: LicenseSignatureEnvelopeStatus;
  updated_at: Date | string;
  voided_at: Date | null | string;
  workspace_id: string;
}

interface ExistingEventRow extends QueryResultRow {
  id: string;
}

const ENVELOPE_COLUMNS = `
  id,
  workspace_id,
  license_id,
  license_revision_number,
  license_document_id,
  provider,
  provider_envelope_id,
  signer_email,
  signer_name,
  source_document_object_key,
  source_document_sha256,
  source_document_size_bytes,
  source_document_archived_at,
  status,
  sent_at,
  completed_at,
  completed_signer_email,
  completed_signer_name,
  completed_document_sha256,
  completed_document_object_key,
  completed_document_size_bytes,
  completed_document_archived_at,
  completion_proof_id,
  completion_certificate_object_key,
  completion_certificate_sha256,
  completion_certificate_content_type,
  completion_certificate_size_bytes,
  completion_certificate_archived_at,
  declined_at,
  decline_reason,
  voided_at,
  failed_at,
  failure_code,
  last_provider_event_id,
  last_provider_event_at,
  created_by_subject,
  created_at,
  updated_at
`;

export class PostgresLicenseSignatureEnvelopeRepository
  implements LicenseSignatureEnvelopeRepository
{
  constructor(private readonly pool: Pool) {}

  async create(
    envelope: LicenseSignatureEnvelope,
    sourceArtifact: StoredLicenseSignatureArtifact,
    events: readonly OutboxEvent[] = [],
  ): Promise<CreateLicenseSignatureEnvelopeResult> {
    const snapshot = envelope.snapshot();
    if (
      snapshot.sourceDocumentArchivedAt !== sourceArtifact.archivedAt ||
      snapshot.sourceDocumentSha256 !== sourceArtifact.sha256 ||
      snapshot.sourceDocumentSizeBytes !== sourceArtifact.sizeBytes
    ) {
      throw new Error("전자서명 원본 보관 메타데이터가 봉투와 일치하지 않습니다.");
    }
    try {
      return await withWorkspaceTransaction(
        this.pool,
        snapshot.workspaceId,
        async (client) => {
          const inserted = await client.query<LicenseSignatureEnvelopeRow>(
            `
              INSERT INTO license_signature_envelopes (
                id, workspace_id, license_id, license_revision_number,
                license_document_id, provider, provider_envelope_id,
                signer_email, signer_name,
                source_document_object_key, source_document_sha256,
                source_document_size_bytes, source_document_archived_at,
                status, sent_at, created_by_subject, created_at, updated_at
              ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9,
                $10, $11, $12, $13, $14, $15, $16, $17, $17
              )
              ON CONFLICT (id) DO NOTHING
              RETURNING ${ENVELOPE_COLUMNS}
            `,
            [
              snapshot.id,
              snapshot.workspaceId,
              snapshot.licenseId,
              snapshot.licenseRevisionNumber,
              snapshot.licenseDocumentId,
              snapshot.provider,
              snapshot.providerEnvelopeId,
              snapshot.signerEmail,
              snapshot.signerName,
              sourceArtifact.objectKey,
              sourceArtifact.sha256,
              sourceArtifact.sizeBytes,
              sourceArtifact.archivedAt,
              snapshot.status,
              snapshot.sentAt ?? null,
              snapshot.createdBySubject,
              snapshot.createdAt,
            ],
          );
          if (inserted.rows[0]) {
            await insertOutboxEvents(client, events);
            return { created: true, record: mapEnvelope(inserted.rows[0]) };
          }
          const existing = await client.query<LicenseSignatureEnvelopeRow>(
            `
              SELECT ${ENVELOPE_COLUMNS}
              FROM license_signature_envelopes
              WHERE workspace_id = $1 AND id = $2
            `,
            [snapshot.workspaceId, snapshot.id],
          );
          if (!existing.rows[0]) {
            throw new DomainConflictError(
              "라이선스 리비전 또는 공급자 봉투가 이미 전자서명 원장에 있습니다.",
            );
          }
          return { created: false, record: mapEnvelope(existing.rows[0]) };
        },
      );
    } catch (error) {
      if (databaseErrorCode(error) === "23505") {
        throw new DomainConflictError(
          "라이선스 리비전 또는 공급자 봉투가 이미 전자서명 원장에 있습니다.",
        );
      }
      throw error;
    }
  }

  async findAllByLicense(workspaceId: string, licenseId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseSignatureEnvelopeRow>(
        `
          SELECT ${ENVELOPE_COLUMNS}
          FROM license_signature_envelopes
          WHERE workspace_id = $1 AND license_id = $2
          ORDER BY license_revision_number DESC, created_at DESC, id DESC
        `,
        [workspaceId, licenseId],
      );
      return result.rows.map(mapEnvelope);
    });
  }

  async findById(workspaceId: string, envelopeId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseSignatureEnvelopeRow>(
        `
          SELECT ${ENVELOPE_COLUMNS}
          FROM license_signature_envelopes
          WHERE workspace_id = $1 AND id = $2
        `,
        [workspaceId, envelopeId],
      );
      return result.rows[0] ? mapEnvelope(result.rows[0]) : null;
    });
  }

  async findByLicenseRevision(
    workspaceId: string,
    licenseId: string,
    revisionNumber: number,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseSignatureEnvelopeRow>(
        `
          SELECT ${ENVELOPE_COLUMNS}
          FROM license_signature_envelopes
          WHERE workspace_id = $1 AND license_id = $2
            AND license_revision_number = $3
        `,
        [workspaceId, licenseId, revisionNumber],
      );
      return result.rows[0] ? mapEnvelope(result.rows[0]) : null;
    });
  }

  async applyEvent(
    input: ApplyLicenseSignatureEnvelopeEventInput,
  ): Promise<ApplyLicenseSignatureEnvelopeEventResult> {
    const snapshot = input.envelope.snapshot();
    if (
      input.event.applied &&
      snapshot.status === "completed" &&
      (!input.artifacts ||
        snapshot.completedDocumentArchivedAt !==
          input.artifacts.completedDocument.archivedAt ||
        snapshot.completedDocumentSha256 !==
          input.artifacts.completedDocument.sha256 ||
        snapshot.completedDocumentSizeBytes !==
          input.artifacts.completedDocument.sizeBytes ||
        snapshot.completionCertificateArchivedAt !==
          input.artifacts.certificate.archivedAt ||
        snapshot.completionCertificateContentType !==
          input.artifacts.certificate.contentType ||
        snapshot.completionCertificateSha256 !==
          input.artifacts.certificate.sha256 ||
        snapshot.completionCertificateSizeBytes !==
          input.artifacts.certificate.sizeBytes)
    ) {
      throw new Error("전자서명 완료 보관 메타데이터가 봉투와 일치하지 않습니다.");
    }
    return withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        const currentResult = await client.query<LicenseSignatureEnvelopeRow>(
          `
            SELECT ${ENVELOPE_COLUMNS}
            FROM license_signature_envelopes
            WHERE workspace_id = $1 AND id = $2
            FOR UPDATE
          `,
          [snapshot.workspaceId, snapshot.id],
        );
        const currentRow = currentResult.rows[0];
        if (!currentRow) throw new Error("전자서명 봉투를 찾을 수 없습니다.");
        const current = mapEnvelope(currentRow);
        const duplicate = await client.query<ExistingEventRow>(
          `
            SELECT id
            FROM license_signature_envelope_events
            WHERE workspace_id = $1 AND provider = $2 AND provider_event_id = $3
          `,
          [
            snapshot.workspaceId,
            input.event.provider,
            input.event.providerEventId,
          ],
        );
        if (duplicate.rows[0]) {
          return { outcome: "duplicate", record: current };
        }
        if (current.updatedAt !== input.expectedUpdatedAt) {
          return { outcome: "concurrent", record: current };
        }
        await client.query(
          `
            INSERT INTO license_signature_envelope_events (
              id, workspace_id, envelope_id, provider, provider_event_id,
              status, applied, payload_sha256, occurred_at, received_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          `,
          [
            input.event.id,
            input.event.workspaceId,
            input.event.envelopeId,
            input.event.provider,
            input.event.providerEventId,
            input.event.status,
            input.event.applied,
            input.event.payloadSha256,
            input.event.occurredAt,
            input.event.receivedAt,
          ],
        );
        let resultRecord = current;
        if (input.event.applied) {
          const updated = await client.query<LicenseSignatureEnvelopeRow>(
            `
              UPDATE license_signature_envelopes
              SET status = $3,
                  sent_at = $4,
                  completed_at = $5,
                  completed_signer_email = $6,
                  completed_signer_name = $7,
                  completed_document_sha256 = $8,
                  completed_document_object_key = $9,
                  completed_document_size_bytes = $10,
                  completed_document_archived_at = $11,
                  completion_proof_id = $12,
                  completion_certificate_object_key = $13,
                  completion_certificate_sha256 = $14,
                  completion_certificate_content_type = $15,
                  completion_certificate_size_bytes = $16,
                  completion_certificate_archived_at = $17,
                  declined_at = $18,
                  decline_reason = $19,
                  voided_at = $20,
                  failed_at = $21,
                  failure_code = $22,
                  last_provider_event_id = $23,
                  last_provider_event_at = $24,
                  updated_at = $25
              WHERE workspace_id = $1 AND id = $2 AND updated_at = $26
              RETURNING ${ENVELOPE_COLUMNS}
            `,
            [
              snapshot.workspaceId,
              snapshot.id,
              snapshot.status,
              snapshot.sentAt ?? null,
              snapshot.completedAt ?? null,
              snapshot.completedSignerEmail ?? null,
              snapshot.completedSignerName ?? null,
              snapshot.completedDocumentSha256 ?? null,
              input.artifacts?.completedDocument.objectKey ?? null,
              snapshot.completedDocumentSizeBytes ?? null,
              snapshot.completedDocumentArchivedAt ?? null,
              snapshot.completionProofId ?? null,
              input.artifacts?.certificate.objectKey ?? null,
              snapshot.completionCertificateSha256 ?? null,
              snapshot.completionCertificateContentType ?? null,
              snapshot.completionCertificateSizeBytes ?? null,
              snapshot.completionCertificateArchivedAt ?? null,
              snapshot.declinedAt ?? null,
              snapshot.declineReason ?? null,
              snapshot.voidedAt ?? null,
              snapshot.failedAt ?? null,
              snapshot.failureCode ?? null,
              snapshot.lastProviderEventId ?? null,
              snapshot.lastProviderEventAt ?? null,
              snapshot.updatedAt,
              input.expectedUpdatedAt,
            ],
          );
          if (!updated.rows[0]) {
            throw new Error("전자서명 봉투 동시 갱신을 적용할 수 없습니다.");
          }
          resultRecord = mapEnvelope(updated.rows[0]);
        }
        if (input.license) {
          const license = input.license.snapshot();
          const updatedLicense = await client.query(
            `
              UPDATE licenses
              SET status = $4,
                  accepted_at = $5,
                  accepted_by_subject = $6,
                  updated_at = $7
              WHERE workspace_id = $1 AND id = $2
                AND revision_number = $3 AND status = 'issued'
            `,
            [
              license.workspaceId,
              license.id,
              license.revisionNumber,
              license.status,
              license.acceptedAt ?? null,
              license.acceptedBySubject ?? null,
              license.updatedAt,
            ],
          );
          if (updatedLicense.rowCount !== 1) {
            throw new DomainConflictError(
              "전자서명 완료 라이선스를 수락 상태로 전이할 수 없습니다.",
            );
          }
        }
        await insertOutboxEvents(client, input.events);
        return { outcome: "applied", record: resultRecord };
      },
    );
  }

  async recordEvents(
    workspaceId: string,
    events: readonly OutboxEvent[],
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      await insertOutboxEvents(client, events);
    });
  }
}

function mapEnvelope(
  row: LicenseSignatureEnvelopeRow,
): LicenseSignatureEnvelopeResponse {
  return {
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    id: row.id,
    licenseDocumentId: row.license_document_id,
    licenseId: row.license_id,
    licenseRevisionNumber: row.license_revision_number,
    provider: row.provider,
    providerEnvelopeId: row.provider_envelope_id,
    signerEmail: row.signer_email,
    signerName: row.signer_name,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.sent_at ? { sentAt: toIsoString(row.sent_at) } : {}),
    ...(row.completed_at
      ? { completedAt: toIsoString(row.completed_at) }
      : {}),
    ...(row.completed_signer_email
      ? { completedSignerEmail: row.completed_signer_email }
      : {}),
    ...(row.completed_signer_name
      ? { completedSignerName: row.completed_signer_name }
      : {}),
    ...(row.completed_document_sha256
      ? { completedDocumentSha256: row.completed_document_sha256 }
      : {}),
    ...(row.completed_document_archived_at
      ? {
          completedDocumentArchivedAt: toIsoString(
            row.completed_document_archived_at,
          ),
        }
      : {}),
    ...(row.completed_document_size_bytes !== null
      ? { completedDocumentSizeBytes: Number(row.completed_document_size_bytes) }
      : {}),
    ...(row.completion_proof_id
      ? { completionProofId: row.completion_proof_id }
      : {}),
    ...(row.completion_certificate_archived_at
      ? {
          completionCertificateArchivedAt: toIsoString(
            row.completion_certificate_archived_at,
          ),
        }
      : {}),
    ...(row.completion_certificate_content_type
      ? {
          completionCertificateContentType:
            row.completion_certificate_content_type,
        }
      : {}),
    ...(row.completion_certificate_sha256
      ? { completionCertificateSha256: row.completion_certificate_sha256 }
      : {}),
    ...(row.completion_certificate_size_bytes !== null
      ? {
          completionCertificateSizeBytes: Number(
            row.completion_certificate_size_bytes,
          ),
        }
      : {}),
    ...(row.declined_at
      ? { declinedAt: toIsoString(row.declined_at) }
      : {}),
    ...(row.decline_reason ? { declineReason: row.decline_reason } : {}),
    ...(row.voided_at ? { voidedAt: toIsoString(row.voided_at) } : {}),
    ...(row.failed_at ? { failedAt: toIsoString(row.failed_at) } : {}),
    ...(row.failure_code ? { failureCode: row.failure_code } : {}),
    ...(row.last_provider_event_id
      ? { lastProviderEventId: row.last_provider_event_id }
      : {}),
    ...(row.last_provider_event_at
      ? { lastProviderEventAt: toIsoString(row.last_provider_event_at) }
      : {}),
    ...(row.source_document_archived_at
      ? { sourceDocumentArchivedAt: toIsoString(row.source_document_archived_at) }
      : {}),
    ...(row.source_document_sha256
      ? { sourceDocumentSha256: row.source_document_sha256 }
      : {}),
    ...(row.source_document_size_bytes !== null
      ? { sourceDocumentSizeBytes: Number(row.source_document_size_bytes) }
      : {}),
  };
}

function databaseErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}
