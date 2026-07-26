import type {
  WorkResponse,
  WorkStatus,
} from "@artist-guild/contracts";
import type {
  OutboxEvent,
  Work,
  WorkRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface WorkRow extends QueryResultRow {
  created_at: Date | string;
  description: null | string;
  id: string;
  status: WorkStatus;
  title: string;
  updated_at: Date | string;
  workspace_id: string;
}

export class PostgresWorkRepository implements WorkRepository {
  constructor(private readonly pool: Pool) {}

  async findAllByWorkspace(workspaceId: string): Promise<WorkResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<WorkRow>(
          `
            SELECT id, workspace_id, title, description, status, created_at, updated_at
            FROM works
            WHERE workspace_id = $1
            ORDER BY updated_at DESC
          `,
          [workspaceId],
        );

        return result.rows.map(mapWork);
      },
    );
  }

  async findById(
    workspaceId: string,
    id: string,
  ): Promise<WorkResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<WorkRow>(
          `
            SELECT id, workspace_id, title, description, status, created_at, updated_at
            FROM works
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, id],
        );
        const row = result.rows[0];

        return row ? mapWork(row) : null;
      },
    );
  }

  async save(
    work: Work,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = work.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO works (
              id,
              workspace_id,
              title,
              description,
              status,
              created_at,
              updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (id) DO UPDATE SET
              title = EXCLUDED.title,
              description = EXCLUDED.description,
              status = EXCLUDED.status,
              updated_at = EXCLUDED.updated_at
            WHERE works.workspace_id = EXCLUDED.workspace_id
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.title,
            snapshot.description ?? null,
            snapshot.status,
            snapshot.createdAt,
            snapshot.updatedAt,
          ],
        );
        await insertOutboxEvents(client, events);
      },
    );
  }
}

function mapWork(row: WorkRow): WorkResponse {
  const work: WorkResponse = {
    createdAt: toIsoString(row.created_at),
    id: row.id,
    status: row.status,
    title: row.title,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
  };

  if (row.description) {
    work.description = row.description;
  }

  return work;
}
