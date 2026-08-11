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
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface LicenseSignatureEnvelopeRow extends QueryResultRow {
  completed_at: Date | null | string;
  completed_document_sha256: null | string;
  completed_signer_email: null | string;
  completed_signer_name: null | string;
  completion_proof_id: null | string;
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
  status,
  sent_at,
  completed_at,
  completed_signer_email,
  completed_signer_name,
  completed_document_sha256,
  completion_proof_id,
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
    events: readonly OutboxEvent[] = [],
  ): Promise<CreateLicenseSignatureEnvelopeResult> {
    const snapshot = envelope.snapshot();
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
                signer_email, signer_name, status, sent_at,
                created_by_subject, created_at, updated_at
              ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13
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
                  completion_proof_id = $9,
                  declined_at = $10,
                  decline_reason = $11,
                  voided_at = $12,
                  failed_at = $13,
                  failure_code = $14,
                  last_provider_event_id = $15,
                  last_provider_event_at = $16,
                  updated_at = $17
              WHERE workspace_id = $1 AND id = $2 AND updated_at = $18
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
              snapshot.completionProofId ?? null,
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
    ...(row.completion_proof_id
      ? { completionProofId: row.completion_proof_id }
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
  };
}

function databaseErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}
