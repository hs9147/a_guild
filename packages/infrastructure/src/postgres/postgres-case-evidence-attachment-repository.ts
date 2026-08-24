import type {
  CaseEvidenceAttachmentFailureCode,
  CaseEvidenceAttachmentStatus,
} from "@artist-guild/contracts";
import type {
  AllocateCaseEvidenceAttachmentInput,
  CaseEvidenceAttachment,
  CaseEvidenceAttachmentRepository,
  CaseEvidenceAttachmentSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import { CaseEvidenceAttachment as AttachmentAggregate } from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface AttachmentRow extends QueryResultRow {
  actual_size_bytes: null | string;
  case_id: string;
  client_sha256: string;
  content_type: string;
  created_at: Date | string;
  created_by_subject: string;
  detected_content_type: null | string;
  evidence_object_key: null | string;
  evidence_stored_at: Date | string | null;
  expected_size_bytes: string;
  expires_at: Date | string;
  failure_code: CaseEvidenceAttachmentFailureCode | null;
  file_name: string;
  format_validation_completed_at: Date | string | null;
  format_validator: null | string;
  id: string;
  inbound_response_id: null | string;
  malware_scan_completed_at: Date | string | null;
  malware_scanner: null | string;
  malware_threat_name: null | string;
  note: null | string;
  origin: "provider_inbound" | "user_submitted";
  received_at: Date | string | null;
  sha256: null | string;
  status: CaseEvidenceAttachmentStatus;
  updated_at: Date | string;
  upload_object_key: string;
  version_number: number;
  workspace_id: string;
}

const COLUMNS = `
  id, workspace_id, case_id, version_number, file_name, note,
  origin, inbound_response_id,
  content_type, detected_content_type, expected_size_bytes,
  actual_size_bytes, client_sha256, sha256, upload_object_key,
  evidence_object_key, status, failure_code, created_by_subject,
  expires_at, received_at, malware_scan_completed_at,
  malware_scanner, malware_threat_name,
  format_validation_completed_at, format_validator,
  evidence_stored_at, created_at, updated_at
`;

export class PostgresCaseEvidenceAttachmentRepository
  implements CaseEvidenceAttachmentRepository
{
  constructor(private readonly pool: Pool) {}

  async createPending(
    input: AllocateCaseEvidenceAttachmentInput,
    events: readonly OutboxEvent[] = [],
  ): Promise<CaseEvidenceAttachmentSnapshot> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [JSON.stringify([input.workspaceId, input.caseId, "attachments"])],
        );
        const version = await client.query<{ next_version: number }>(
          `
            SELECT COALESCE(MAX(version_number), 0)::integer + 1 AS next_version
            FROM case_evidence_attachments
            WHERE workspace_id = $1 AND case_id = $2
          `,
          [input.workspaceId, input.caseId],
        );
        const attachment = AttachmentAggregate.create({
          ...input,
          versionNumber: version.rows[0]?.next_version ?? 1,
        });
        const item = attachment.snapshot();
        const inserted = await client.query<AttachmentRow>(
          `
            INSERT INTO case_evidence_attachments (
              id, workspace_id, case_id, version_number, file_name,
              note, origin, inbound_response_id, content_type,
              expected_size_bytes, client_sha256,
              upload_object_key, status, created_by_subject, expires_at,
              created_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
              $11, $12, $13, $14, $15, $16, $17
            )
            ON CONFLICT (id) DO NOTHING
            RETURNING ${COLUMNS}
          `,
          [
            item.id,
            item.workspaceId,
            item.caseId,
            item.versionNumber,
            item.fileName,
            item.note ?? null,
            item.origin,
            item.inboundResponseId ?? null,
            item.contentType,
            item.expectedSizeBytes,
            item.clientSha256,
            item.uploadObjectKey,
            item.status,
            item.createdBySubject,
            item.expiresAt,
            item.createdAt,
            item.updatedAt,
          ],
        );
        if (inserted.rows[0]) {
          await insertOutboxEvents(client, events);
          return mapAttachment(inserted.rows[0]);
        }
        const existing = await client.query<AttachmentRow>(
          `SELECT ${COLUMNS} FROM case_evidence_attachments WHERE id = $1`,
          [item.id],
        );
        if (!existing.rows[0]) {
          throw new Error("사건 증거 첨부 멱등 레코드를 찾을 수 없습니다.");
        }
        return mapAttachment(existing.rows[0]);
      },
    );
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseEvidenceAttachmentSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<AttachmentRow>(
          `
            SELECT ${COLUMNS}
            FROM case_evidence_attachments
            WHERE workspace_id = $1 AND case_id = $2
            ORDER BY version_number DESC, id DESC
          `,
          [workspaceId, caseId],
        );
        return result.rows.map(mapAttachment);
      },
    );
  }

  async findById(
    workspaceId: string,
    attachmentId: string,
  ): Promise<CaseEvidenceAttachmentSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<AttachmentRow>(
          `
            SELECT ${COLUMNS}
            FROM case_evidence_attachments
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, attachmentId],
        );
        return result.rows[0] ? mapAttachment(result.rows[0]) : null;
      },
    );
  }

  async save(
    attachment: CaseEvidenceAttachment,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const item = attachment.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      item.workspaceId,
      async (client) => {
        const result = await client.query(
          `
            UPDATE case_evidence_attachments SET
              detected_content_type = $3,
              actual_size_bytes = $4,
              sha256 = $5,
              evidence_object_key = $6,
              status = $7,
              failure_code = $8,
              received_at = $9,
              malware_scan_completed_at = $10,
              malware_scanner = $11,
              malware_threat_name = $12,
              format_validation_completed_at = $13,
              format_validator = $14,
              evidence_stored_at = $15,
              updated_at = $16
            WHERE workspace_id = $1 AND id = $2
            RETURNING id
          `,
          [
            item.workspaceId,
            item.id,
            item.detectedContentType ?? null,
            item.actualSizeBytes ?? null,
            item.sha256 ?? null,
            item.evidenceObjectKey ?? null,
            item.status,
            item.failureCode ?? null,
            item.receivedAt ?? null,
            item.malwareScanCompletedAt ?? null,
            item.malwareScanner ?? null,
            item.malwareThreatName ?? null,
            item.formatValidationCompletedAt ?? null,
            item.formatValidator ?? null,
            item.evidenceStoredAt ?? null,
            item.updatedAt,
          ],
        );
        if (result.rowCount !== 1) {
          throw new Error("사건 증거 첨부 저장 대상을 찾을 수 없습니다.");
        }
        await insertOutboxEvents(client, events);
      },
    );
  }
}

function mapAttachment(row: AttachmentRow): CaseEvidenceAttachmentSnapshot {
  return {
    caseId: row.case_id,
    clientSha256: row.client_sha256,
    contentType: row.content_type,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    expectedSizeBytes: Number(row.expected_size_bytes),
    expiresAt: toIsoString(row.expires_at),
    fileName: row.file_name,
    id: row.id,
    ...(row.inbound_response_id
      ? { inboundResponseId: row.inbound_response_id }
      : {}),
    origin: row.origin,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    uploadObjectKey: row.upload_object_key,
    versionNumber: row.version_number,
    workspaceId: row.workspace_id,
    ...(row.actual_size_bytes !== null
      ? { actualSizeBytes: Number(row.actual_size_bytes) }
      : {}),
    ...(row.detected_content_type
      ? { detectedContentType: row.detected_content_type }
      : {}),
    ...(row.evidence_object_key
      ? { evidenceObjectKey: row.evidence_object_key }
      : {}),
    ...(row.evidence_stored_at
      ? { evidenceStoredAt: toIsoString(row.evidence_stored_at) }
      : {}),
    ...(row.failure_code ? { failureCode: row.failure_code } : {}),
    ...(row.format_validation_completed_at
      ? {
          formatValidationCompletedAt: toIsoString(
            row.format_validation_completed_at,
          ),
        }
      : {}),
    ...(row.format_validator ? { formatValidator: row.format_validator } : {}),
    ...(row.malware_scan_completed_at
      ? {
          malwareScanCompletedAt: toIsoString(
            row.malware_scan_completed_at,
          ),
        }
      : {}),
    ...(row.malware_scanner ? { malwareScanner: row.malware_scanner } : {}),
    ...(row.malware_threat_name
      ? { malwareThreatName: row.malware_threat_name }
      : {}),
    ...(row.note ? { note: row.note } : {}),
    ...(row.received_at ? { receivedAt: toIsoString(row.received_at) } : {}),
    ...(row.sha256 ? { sha256: row.sha256 } : {}),
  };
}
