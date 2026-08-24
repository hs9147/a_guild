import type {
  AuditExportEvent,
  AuditExportRecord,
  AuditExportRepository,
  OutboxEvent,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface AuditEventRow extends QueryResultRow {
  aggregate_id: string;
  aggregate_type: string;
  event_type: string;
  id: string;
  occurred_at: Date | string;
  payload: Record<string, unknown>;
  version: number;
  workspace_id: string;
}

export class PostgresAuditExportRepository implements AuditExportRepository {
  constructor(private readonly pool: Pool) {}

  async listEvents(input: {
    from: string;
    limit: number;
    to: string;
    workspaceId: string;
  }): Promise<AuditExportEvent[]> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100_001) {
      throw new Error("감사 export limit이 올바르지 않습니다.");
    }
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const result = await client.query<AuditEventRow>(
        `SELECT id, workspace_id, aggregate_type, aggregate_id,
           event_type, version, payload, occurred_at
         FROM outbox_events
         WHERE workspace_id = $1 AND occurred_at >= $2 AND occurred_at <= $3
         ORDER BY occurred_at ASC, id ASC
         LIMIT $4`,
        [input.workspaceId, input.from, input.to, input.limit],
      );
      return result.rows.map((row) => ({
        aggregateId: row.aggregate_id,
        aggregateType: row.aggregate_type,
        id: row.id,
        occurredAt: toIsoString(row.occurred_at),
        payload: structuredClone(row.payload),
        type: row.event_type,
        version: row.version,
        workspaceId: row.workspace_id,
      }));
    });
  }

  async saveExport(record: AuditExportRecord, event: OutboxEvent): Promise<void> {
    await withWorkspaceTransaction(this.pool, record.workspaceId, async (client) => {
      await client.query(
        `INSERT INTO audit_exports (
           id, workspace_id, requested_by_subject_hash, format,
           range_from, range_to, event_count, content_sha256, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          record.id,
          record.workspaceId,
          record.requestedBySubjectHash,
          record.format,
          record.from,
          record.to,
          record.eventCount,
          record.contentSha256,
          record.createdAt,
        ],
      );
      await insertOutboxEvents(client, [event]);
    });
  }
}
