import type {
  MonitoringProviderBillingSourceRecord,
  MonitoringProviderBillingSourceRepository,
  SaveMonitoringProviderBillingSourceResult,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface BillingSourceRow extends QueryResultRow {
  archived_at: Date | string;
  content_type: string;
  import_id: string;
  object_key: string;
  sha256: string;
  size_bytes: string;
  workspace_id: string;
}

const SOURCE_COLUMNS = `
  workspace_id,
  import_id,
  sha256,
  object_key,
  content_type,
  size_bytes,
  archived_at
`;

export class PostgresMonitoringProviderBillingSourceRepository
  implements MonitoringProviderBillingSourceRepository
{
  constructor(private readonly pool: Pool) {}

  async save(
    record: MonitoringProviderBillingSourceRecord,
  ): Promise<SaveMonitoringProviderBillingSourceResult> {
    return withWorkspaceTransaction(
      this.pool,
      record.workspaceId,
      async (client) => {
        const inserted = await client.query<BillingSourceRow>(
          `
            INSERT INTO monitoring_provider_billing_sources (
              workspace_id, import_id, sha256, object_key,
              content_type, size_bytes, archived_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (workspace_id, import_id) DO NOTHING
            RETURNING ${SOURCE_COLUMNS}
          `,
          [
            record.workspaceId,
            record.importId,
            record.sha256,
            record.objectKey,
            record.contentType,
            record.sizeBytes,
            record.archivedAt,
          ],
        );
        if (inserted.rows[0]) {
          return { created: true, record: mapSource(inserted.rows[0]) };
        }
        const existing = await client.query<BillingSourceRow>(
          `
            SELECT ${SOURCE_COLUMNS}
            FROM monitoring_provider_billing_sources
            WHERE workspace_id = $1 AND import_id = $2
          `,
          [record.workspaceId, record.importId],
        );
        if (!existing.rows[0]) {
          throw new Error("청구 원문 중복 저장 결과를 복원할 수 없습니다.");
        }
        return { created: false, record: mapSource(existing.rows[0]) };
      },
    );
  }
}

function mapSource(row: BillingSourceRow): MonitoringProviderBillingSourceRecord {
  return {
    archivedAt: toIsoString(row.archived_at),
    contentType: row.content_type,
    importId: row.import_id,
    objectKey: row.object_key,
    sha256: row.sha256,
    sizeBytes: Number(row.size_bytes),
    workspaceId: row.workspace_id,
  };
}
