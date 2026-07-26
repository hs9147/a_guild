import type {
  ClaimedOutboxEvent,
  ClaimOutboxEventsInput,
  OutboxAggregateType,
  OutboxEventType,
  OutboxRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";

interface OutboxRow extends QueryResultRow {
  aggregate_id: string;
  aggregate_type: OutboxAggregateType;
  attempts: number;
  event_type: OutboxEventType;
  id: string;
  occurred_at: Date | string;
  payload: Record<string, unknown>;
  version: 1;
  workspace_id: string;
}

export class PostgresOutboxRepository implements OutboxRepository {
  constructor(private readonly pool: Pool) {}

  async claim(
    input: ClaimOutboxEventsInput,
  ): Promise<ClaimedOutboxEvent[]> {
    const result = await this.pool.query<OutboxRow>(
      `
        WITH candidates AS (
          SELECT id
          FROM outbox_events
          WHERE published_at IS NULL
            AND available_at <= $3
            AND (claimed_until IS NULL OR claimed_until <= $3)
          ORDER BY available_at ASC, occurred_at ASC, id ASC
          FOR UPDATE SKIP LOCKED
          LIMIT $1
        )
        UPDATE outbox_events AS event
        SET
          claimed_by = $2,
          claimed_until = $4,
          attempts = event.attempts + 1
        FROM candidates
        WHERE event.id = candidates.id
        RETURNING
          event.id,
          event.workspace_id,
          event.aggregate_type,
          event.aggregate_id,
          event.event_type,
          event.version,
          event.payload,
          event.occurred_at,
          event.attempts
      `,
      [
        input.limit,
        input.workerId,
        input.now,
        input.claimedUntil,
      ],
    );

    return result.rows.map(mapOutboxEvent);
  }

  async markFailed(
    eventId: string,
    workerId: string,
    error: string,
    availableAt: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE outbox_events
        SET
          available_at = $3,
          claimed_by = NULL,
          claimed_until = NULL,
          last_error = $4
        WHERE id = $1
          AND claimed_by = $2
          AND published_at IS NULL
      `,
      [eventId, workerId, availableAt, error],
    );

    return result.rowCount === 1;
  }

  async markPublished(
    eventId: string,
    workerId: string,
    publishedAt: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE outbox_events
        SET
          published_at = $3,
          claimed_by = NULL,
          claimed_until = NULL,
          last_error = NULL
        WHERE id = $1
          AND claimed_by = $2
          AND published_at IS NULL
      `,
      [eventId, workerId, publishedAt],
    );

    return result.rowCount === 1;
  }
}

function mapOutboxEvent(row: OutboxRow): ClaimedOutboxEvent {
  return {
    aggregateId: row.aggregate_id,
    aggregateType: row.aggregate_type,
    attempts: row.attempts,
    id: row.id,
    occurredAt: toIsoString(row.occurred_at),
    payload: structuredClone(row.payload),
    type: row.event_type,
    version: row.version,
    workspaceId: row.workspace_id,
  };
}
