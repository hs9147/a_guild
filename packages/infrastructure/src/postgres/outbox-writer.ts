import type { OutboxEvent } from "@artist-guild/domain";
import type { PoolClient } from "pg";

export async function insertOutboxEvents(
  client: PoolClient,
  events: readonly OutboxEvent[],
): Promise<void> {
  for (const event of events) {
    await client.query(
      `
        INSERT INTO outbox_events (
          id,
          workspace_id,
          aggregate_type,
          aggregate_id,
          event_type,
          version,
          payload,
          occurred_at,
          available_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $8)
        ON CONFLICT (id) DO NOTHING
      `,
      [
        event.id,
        event.workspaceId,
        event.aggregateType,
        event.aggregateId,
        event.type,
        event.version,
        JSON.stringify(event.payload),
        event.occurredAt,
      ],
    );
  }
}
