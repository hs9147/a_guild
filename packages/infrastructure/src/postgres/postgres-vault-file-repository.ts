import type {
  VaultFileFailureCode,
  VaultFileKind,
  VaultFileStatus,
  VaultFileVisibility,
} from "@artist-guild/contracts";
import type {
  OutboxEvent,
  VaultFile,
  VaultFileRepository,
  VaultFileSnapshot,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface VaultFileRow extends QueryResultRow {
  actual_size_bytes: null | number | string;
  client_sha256: null | string;
  content_type: string;
  created_at: Date | string;
  detected_content_type: null | string;
  derivative_content_type: null | string;
  derivative_created_at: Date | null | string;
  derivative_height: null | number;
  derivative_object_key: null | string;
  derivative_processor: null | string;
  derivative_sha256: null | string;
  derivative_size_bytes: null | number | string;
  derivative_width: null | number;
  expected_size_bytes: number | string;
  expires_at: Date | string;
  failure_code: null | VaultFileFailureCode;
  file_kind: VaultFileKind;
  file_name: string;
  format_validation_completed_at: Date | null | string;
  format_validator: null | string;
  id: string;
  malware_scan_completed_at: Date | null | string;
  malware_scanner: null | string;
  malware_threat_name: null | string;
  object_key: string;
  received_at: Date | null | string;
  sha256: null | string;
  source_stored_at: Date | null | string;
  status: VaultFileStatus;
  updated_at: Date | string;
  version_number: number;
  work_id: string;
  workspace_id: string;
  visibility: VaultFileVisibility;
  visibility_changed_at: Date | string;
  visibility_changed_by_subject: string;
}

const VAULT_FILE_COLUMNS = `
  id,
  workspace_id,
  work_id,
  version_number,
  file_kind,
  file_name,
  content_type,
  detected_content_type,
  format_validation_completed_at,
  format_validator,
  malware_scan_completed_at,
  malware_scanner,
  malware_threat_name,
  object_key,
  expected_size_bytes,
  actual_size_bytes,
  client_sha256,
  sha256,
  status,
  failure_code,
  expires_at,
  received_at,
  created_at,
  updated_at,
  source_stored_at,
  derivative_object_key,
  derivative_content_type,
  derivative_created_at,
  derivative_height,
  derivative_processor,
  derivative_sha256,
  derivative_size_bytes,
  derivative_width,
  visibility,
  visibility_changed_at,
  visibility_changed_by_subject
`;

export class PostgresVaultFileRepository
  implements VaultFileRepository
{
  constructor(private readonly pool: Pool) {}

  async findAllByWork(
    workspaceId: string,
    workId: string,
  ): Promise<VaultFileSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<VaultFileRow>(
          `
            SELECT ${VAULT_FILE_COLUMNS}
            FROM vault_files
            WHERE workspace_id = $1 AND work_id = $2
            ORDER BY version_number ASC, id ASC
          `,
          [workspaceId, workId],
        );

        return result.rows.map(mapVaultFile);
      },
    );
  }

  async findPageByWork(input: {
    after?: { id: string; versionNumber: number };
    limit: number;
    workspaceId: string;
    workId: string;
  }): Promise<VaultFileSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<VaultFileRow>(
          `
            SELECT ${VAULT_FILE_COLUMNS}
            FROM vault_files
            WHERE workspace_id = $1 AND work_id = $2
              AND (
                $3::integer IS NULL OR
                (version_number, id) > ($3::integer, $4::text)
              )
            ORDER BY version_number ASC, id ASC
            LIMIT $5
          `,
          [
            input.workspaceId,
            input.workId,
            input.after?.versionNumber ?? null,
            input.after?.id ?? null,
            input.limit,
          ],
        );

        return result.rows.map(mapVaultFile);
      },
    );
  }

  async findById(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<VaultFileRow>(
          `
            SELECT ${VAULT_FILE_COLUMNS}
            FROM vault_files
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, fileId],
        );
        const row = result.rows[0];
        return row ? mapVaultFile(row) : null;
      },
    );
  }

  async nextVersionNumber(
    workspaceId: string,
    workId: string,
  ): Promise<number> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<{ next_version: number }>(
          `
            SELECT COALESCE(MAX(version_number), 0)::integer + 1
              AS next_version
            FROM vault_files
            WHERE workspace_id = $1 AND work_id = $2
          `,
          [workspaceId, workId],
        );

        return result.rows[0]?.next_version ?? 1;
      },
    );
  }

  async save(
    file: VaultFile,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = file.snapshot();

    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO vault_files (
              id,
              workspace_id,
              work_id,
              version_number,
              file_kind,
              file_name,
              content_type,
              detected_content_type,
              format_validation_completed_at,
              format_validator,
              malware_scan_completed_at,
              malware_scanner,
              malware_threat_name,
              object_key,
              expected_size_bytes,
              actual_size_bytes,
              client_sha256,
              sha256,
              status,
              failure_code,
              expires_at,
              received_at,
              created_at,
              updated_at,
              source_stored_at,
              derivative_object_key,
              derivative_content_type,
              derivative_created_at,
              derivative_height,
              derivative_processor,
              derivative_sha256,
              derivative_size_bytes,
              derivative_width,
              visibility,
              visibility_changed_at,
              visibility_changed_by_subject
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9,
              $10, $11, $12, $13, $14, $15, $16, $17, $18,
              $19, $20, $21, $22, $23, $24, $25, $26, $27,
              $28, $29, $30, $31, $32, $33, $34, $35, $36
            )
            ON CONFLICT (id) DO UPDATE SET
              actual_size_bytes = EXCLUDED.actual_size_bytes,
              detected_content_type = EXCLUDED.detected_content_type,
              derivative_content_type =
                EXCLUDED.derivative_content_type,
              derivative_created_at =
                EXCLUDED.derivative_created_at,
              derivative_height = EXCLUDED.derivative_height,
              derivative_object_key =
                EXCLUDED.derivative_object_key,
              derivative_processor = EXCLUDED.derivative_processor,
              derivative_sha256 = EXCLUDED.derivative_sha256,
              derivative_size_bytes =
                EXCLUDED.derivative_size_bytes,
              derivative_width = EXCLUDED.derivative_width,
              visibility = CASE WHEN $37::boolean
                THEN EXCLUDED.visibility ELSE vault_files.visibility END,
              visibility_changed_at = CASE WHEN $37::boolean
                THEN EXCLUDED.visibility_changed_at
                ELSE vault_files.visibility_changed_at END,
              visibility_changed_by_subject = CASE WHEN $37::boolean
                THEN EXCLUDED.visibility_changed_by_subject
                ELSE vault_files.visibility_changed_by_subject END,
              format_validation_completed_at =
                EXCLUDED.format_validation_completed_at,
              format_validator = EXCLUDED.format_validator,
              malware_scan_completed_at =
                EXCLUDED.malware_scan_completed_at,
              malware_scanner = EXCLUDED.malware_scanner,
              malware_threat_name = EXCLUDED.malware_threat_name,
              object_key = EXCLUDED.object_key,
              sha256 = EXCLUDED.sha256,
              source_stored_at = EXCLUDED.source_stored_at,
              status = EXCLUDED.status,
              failure_code = EXCLUDED.failure_code,
              received_at = EXCLUDED.received_at,
              updated_at = GREATEST(vault_files.updated_at, EXCLUDED.updated_at)
            WHERE vault_files.workspace_id = EXCLUDED.workspace_id
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.workId,
            snapshot.versionNumber,
            snapshot.fileKind,
            snapshot.fileName,
            snapshot.contentType,
            snapshot.detectedContentType ?? null,
            snapshot.formatValidationCompletedAt ?? null,
            snapshot.formatValidator ?? null,
            snapshot.malwareScanCompletedAt ?? null,
            snapshot.malwareScanner ?? null,
            snapshot.malwareThreatName ?? null,
            snapshot.objectKey,
            snapshot.expectedSizeBytes,
            snapshot.actualSizeBytes ?? null,
            snapshot.clientSha256 ?? null,
            snapshot.sha256 ?? null,
            snapshot.status,
            snapshot.failureCode ?? null,
            snapshot.expiresAt,
            snapshot.receivedAt ?? null,
            snapshot.createdAt,
            snapshot.updatedAt,
            snapshot.sourceStoredAt ?? null,
            snapshot.derivativeObjectKey ?? null,
            snapshot.derivativeContentType ?? null,
            snapshot.derivativeCreatedAt ?? null,
            snapshot.derivativeHeight ?? null,
            snapshot.derivativeProcessor ?? null,
            snapshot.derivativeSha256 ?? null,
            snapshot.derivativeSizeBytes ?? null,
            snapshot.derivativeWidth ?? null,
            snapshot.visibility,
            snapshot.visibilityChangedAt,
            snapshot.visibilityChangedBySubject,
            events.some(
              (event) => event.type === "vault.file.visibility.changed",
            ),
          ],
        );
        await insertOutboxEvents(client, events);
      },
    );
  }
}

function mapVaultFile(row: VaultFileRow): VaultFileSnapshot {
  const file: VaultFileSnapshot = {
    contentType: row.content_type,
    createdAt: toIsoString(row.created_at),
    expectedSizeBytes: Number(row.expected_size_bytes),
    expiresAt: toIsoString(row.expires_at),
    fileKind: row.file_kind,
    fileName: row.file_name,
    id: row.id,
    objectKey: row.object_key,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    versionNumber: row.version_number,
    workId: row.work_id,
    workspaceId: row.workspace_id,
    visibility: row.visibility,
    visibilityChangedAt: toIsoString(row.visibility_changed_at),
    visibilityChangedBySubject: row.visibility_changed_by_subject,
  };

  if (row.actual_size_bytes !== null) {
    file.actualSizeBytes = Number(row.actual_size_bytes);
  }

  if (row.client_sha256) {
    file.clientSha256 = row.client_sha256;
  }

  if (row.detected_content_type) {
    file.detectedContentType = row.detected_content_type;
  }

  if (row.derivative_content_type) {
    file.derivativeContentType = row.derivative_content_type;
  }

  if (row.derivative_created_at) {
    file.derivativeCreatedAt = toIsoString(
      row.derivative_created_at,
    );
  }

  if (row.derivative_height !== null) {
    file.derivativeHeight = row.derivative_height;
  }

  if (row.derivative_object_key) {
    file.derivativeObjectKey = row.derivative_object_key;
  }

  if (row.derivative_processor) {
    file.derivativeProcessor = row.derivative_processor;
  }

  if (row.derivative_sha256) {
    file.derivativeSha256 = row.derivative_sha256;
  }

  if (row.derivative_size_bytes !== null) {
    file.derivativeSizeBytes = Number(row.derivative_size_bytes);
  }

  if (row.derivative_width !== null) {
    file.derivativeWidth = row.derivative_width;
  }

  if (row.format_validation_completed_at) {
    file.formatValidationCompletedAt = toIsoString(
      row.format_validation_completed_at,
    );
  }

  if (row.format_validator) {
    file.formatValidator = row.format_validator;
  }

  if (row.malware_scan_completed_at) {
    file.malwareScanCompletedAt = toIsoString(
      row.malware_scan_completed_at,
    );
  }

  if (row.malware_scanner) {
    file.malwareScanner = row.malware_scanner;
  }

  if (row.malware_threat_name) {
    file.malwareThreatName = row.malware_threat_name;
  }

  if (row.failure_code) {
    file.failureCode = row.failure_code;
  }

  if (row.received_at) {
    file.receivedAt = toIsoString(row.received_at);
  }

  if (row.sha256) {
    file.sha256 = row.sha256;
  }

  if (row.source_stored_at) {
    file.sourceStoredAt = toIsoString(row.source_stored_at);
  }

  return file;
}
