import type {
  ClaimInboxEventInput,
  InboxClaimResult,
  InboxRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

interface ReceiptStatusRow extends QueryResultRow {
  status: "completed" | "failed" | "processing";
}

export class PostgresInboxRepository implements InboxRepository {
  constructor(private readonly pool: Pool) {}

  async claim(
    input: ClaimInboxEventInput,
  ): Promise<InboxClaimResult> {
    const claimed = await this.pool.query<ReceiptStatusRow>(
      `
        INSERT INTO consumer_event_receipts (
          consumer_name,
          event_id,
          workspace_id,
          event_type,
          status,
          attempts,
          claimed_by,
          claimed_until,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, 'processing', 1, $5, $6, $7, $7)
        ON CONFLICT (consumer_name, event_id) DO UPDATE SET
          status = 'processing',
          attempts = consumer_event_receipts.attempts + 1,
          claimed_by = EXCLUDED.claimed_by,
          claimed_until = EXCLUDED.claimed_until,
          last_error = NULL,
          updated_at = EXCLUDED.updated_at
        WHERE consumer_event_receipts.status <> 'completed'
          AND (
            consumer_event_receipts.claimed_until IS NULL
            OR consumer_event_receipts.claimed_until <= EXCLUDED.updated_at
          )
        RETURNING status
      `,
      [
        input.consumerName,
        input.eventId,
        input.workspaceId,
        input.eventType,
        input.workerId,
        input.claimedUntil,
        input.now,
      ],
    );

    if (claimed.rowCount === 1) {
      return "claimed";
    }

    const existing = await this.pool.query<ReceiptStatusRow>(
      `
        SELECT status
        FROM consumer_event_receipts
        WHERE consumer_name = $1 AND event_id = $2
      `,
      [input.consumerName, input.eventId],
    );

    return existing.rows[0]?.status === "completed"
      ? "already_processed"
      : "busy";
  }

  async markCompleted(
    consumerName: string,
    eventId: string,
    workerId: string,
    processedAt: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE consumer_event_receipts
        SET
          status = 'completed',
          claimed_by = NULL,
          claimed_until = NULL,
          processed_at = $4,
          last_error = NULL,
          updated_at = $4
        WHERE consumer_name = $1
          AND event_id = $2
          AND claimed_by = $3
          AND status = 'processing'
      `,
      [consumerName, eventId, workerId, processedAt],
    );

    return result.rowCount === 1;
  }

  async markFailed(
    consumerName: string,
    eventId: string,
    workerId: string,
    error: string,
    failedAt: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE consumer_event_receipts
        SET
          status = 'failed',
          claimed_by = NULL,
          claimed_until = NULL,
          last_error = $4,
          updated_at = $5
        WHERE consumer_name = $1
          AND event_id = $2
          AND claimed_by = $3
          AND status = 'processing'
      `,
      [consumerName, eventId, workerId, error, failedAt],
    );

    return result.rowCount === 1;
  }
}
