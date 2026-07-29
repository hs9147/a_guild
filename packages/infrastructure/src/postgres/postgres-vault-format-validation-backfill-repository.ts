import type {
  FindVaultFormatValidationBackfillEventsInput,
  OutboxEvent,
  OutboxEventType,
  VaultFormatValidationBackfillRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";

interface VaultFormatValidationEventRow extends QueryResultRow {
  aggregate_id: string;
  aggregate_type: "vault_file";
  event_type: OutboxEventType;
  id: string;
  occurred_at: Date | string;
  payload: Record<string, unknown>;
  version: 1;
  workspace_id: string;
}

export class PostgresVaultFormatValidationBackfillRepository
  implements VaultFormatValidationBackfillRepository
{
  constructor(private readonly pool: Pool) {}

  async findReady(
    input: FindVaultFormatValidationBackfillEventsInput,
  ): Promise<OutboxEvent[]> {
    const result =
      await this.pool.query<VaultFormatValidationEventRow>(
        `
          SELECT
            event.id,
            event.workspace_id,
            event.aggregate_type,
            event.aggregate_id,
            event.event_type,
            event.version,
            event.payload,
            event.occurred_at
          FROM outbox_events AS event
          LEFT JOIN consumer_event_receipts AS receipt
            ON receipt.consumer_name = $1
            AND receipt.event_id = event.id
          WHERE event.event_type = $6
            AND event.aggregate_type = 'vault_file'
            AND (
              receipt.event_id IS NULL
              OR receipt.attempts < $5
            )
            AND (
              receipt.event_id IS NULL
              OR (
                receipt.status = 'failed'
                AND receipt.updated_at <=
                  $2::timestamptz -
                  (
                    interval '1 millisecond' *
                    $4::double precision
                  )
              )
              OR (
                receipt.status = 'processing'
                AND (
                  receipt.claimed_until IS NULL
                  OR receipt.claimed_until <= $2
                )
              )
            )
          ORDER BY event.occurred_at ASC, event.id ASC
          LIMIT $3
        `,
        [
          input.consumerName,
          input.now,
          input.limit,
          input.retryDelayMs,
          input.maxAttempts,
          input.eventType,
        ],
      );

    return result.rows.map(mapEvent);
  }
}

function mapEvent(
  row: VaultFormatValidationEventRow,
): OutboxEvent {
  return {
    aggregateId: row.aggregate_id,
    aggregateType: row.aggregate_type,
    id: row.id,
    occurredAt: toIsoString(row.occurred_at),
    payload: structuredClone(row.payload),
    type: row.event_type,
    version: row.version,
    workspaceId: row.workspace_id,
  };
}
