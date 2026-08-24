import type { EventOperationsMetrics, EventOperationsRepository } from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

interface MetricsRow extends QueryResultRow {
  inbox_completed: string;
  inbox_failed: string;
  inbox_max_attempts: number | null;
  inbox_oldest_unfinished_at: Date | null;
  inbox_processing: string;
  outbox_failed: string;
  outbox_max_attempts: number | null;
  outbox_oldest_pending_at: Date | null;
  outbox_pending: string;
  outbox_published_retained: string;
}

export class PostgresEventOperationsRepository implements EventOperationsRepository {
  constructor(private readonly pool: Pool) {}
  async metrics(workspaceId: string): Promise<EventOperationsMetrics> {
    const result = await this.pool.query<MetricsRow>(`
      SELECT
        (SELECT count(*) FROM outbox_events WHERE workspace_id=$1 AND published_at IS NULL)::text outbox_pending,
        (SELECT count(*) FROM outbox_events WHERE workspace_id=$1 AND published_at IS NULL AND last_error IS NOT NULL)::text outbox_failed,
        (SELECT count(*) FROM outbox_events WHERE workspace_id=$1 AND published_at IS NOT NULL)::text outbox_published_retained,
        (SELECT min(occurred_at) FROM outbox_events WHERE workspace_id=$1 AND published_at IS NULL) outbox_oldest_pending_at,
        (SELECT max(attempts) FROM outbox_events WHERE workspace_id=$1) outbox_max_attempts,
        (SELECT count(*) FROM consumer_event_receipts WHERE workspace_id=$1 AND status='processing')::text inbox_processing,
        (SELECT count(*) FROM consumer_event_receipts WHERE workspace_id=$1 AND status='failed')::text inbox_failed,
        (SELECT count(*) FROM consumer_event_receipts WHERE workspace_id=$1 AND status='completed')::text inbox_completed,
        (SELECT min(created_at) FROM consumer_event_receipts WHERE workspace_id=$1 AND status<>'completed') inbox_oldest_unfinished_at,
        (SELECT max(attempts) FROM consumer_event_receipts WHERE workspace_id=$1) inbox_max_attempts
    `, [workspaceId]);
    const row = result.rows[0]!;
    return {
      inbox: { completed: Number(row.inbox_completed), failed: Number(row.inbox_failed), maximumAttempts: row.inbox_max_attempts ?? 0, ...(row.inbox_oldest_unfinished_at ? { oldestUnfinishedAt: row.inbox_oldest_unfinished_at.toISOString() } : {}), processing: Number(row.inbox_processing) },
      outbox: { failed: Number(row.outbox_failed), maximumAttempts: row.outbox_max_attempts ?? 0, ...(row.outbox_oldest_pending_at ? { oldestPendingAt: row.outbox_oldest_pending_at.toISOString() } : {}), pending: Number(row.outbox_pending), publishedRetained: Number(row.outbox_published_retained) },
    };
  }
  async prune(input: Parameters<EventOperationsRepository["prune"]>[0]) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const outbox = await client.query(`WITH candidates AS (SELECT id FROM outbox_events WHERE published_at < $1 AND claimed_by IS NULL ORDER BY published_at,id LIMIT $2 FOR UPDATE SKIP LOCKED) DELETE FROM outbox_events o USING candidates c WHERE o.id=c.id`, [input.outboxBefore, input.limit]);
      const inbox = await client.query(`WITH candidates AS (SELECT consumer_name,event_id FROM consumer_event_receipts WHERE status='completed' AND processed_at < $1 ORDER BY processed_at,consumer_name,event_id LIMIT $2 FOR UPDATE SKIP LOCKED) DELETE FROM consumer_event_receipts r USING candidates c WHERE r.consumer_name=c.consumer_name AND r.event_id=c.event_id`, [input.inboxBefore, input.limit]);
      await client.query(`INSERT INTO event_retention_runs (id,outbox_before,inbox_before,outbox_deleted,inbox_deleted,completed_at) VALUES ($1,$2,$3,$4,$5,$6)`, [input.runId,input.outboxBefore,input.inboxBefore,outbox.rowCount ?? 0,inbox.rowCount ?? 0,input.completedAt]);
      await client.query("COMMIT");
      return { completedAt: input.completedAt, inboxBefore: input.inboxBefore, inboxDeleted: inbox.rowCount ?? 0, outboxBefore: input.outboxBefore, outboxDeleted: outbox.rowCount ?? 0, runId: input.runId };
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
}
