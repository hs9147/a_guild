import type { MonitoringAllowlistEntryResponse } from "@artist-guild/contracts";
import type {
  MonitoringAllowlistRepository,
  SaveMonitoringAllowlistEntryResult,
} from "@artist-guild/domain";
import { DomainConflictError } from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface MonitoringAllowlistRow extends QueryResultRow {
  created_at: Date | string;
  domain: string;
  id: string;
  include_subdomains: boolean;
  note: null | string;
  updated_at: Date | string;
  work_id: null | string;
  workspace_id: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  work_id,
  domain,
  include_subdomains,
  note,
  created_at,
  updated_at
`;

export class PostgresMonitoringAllowlistRepository
  implements MonitoringAllowlistRepository
{
  constructor(private readonly pool: Pool) {}

  async delete(
    workspaceId: string,
    entryId: string,
  ): Promise<boolean> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query(
          `
            DELETE FROM monitoring_allowlist_entries
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, entryId],
        );

        return result.rowCount === 1;
      },
    );
  }

  async findAll(
    workspaceId: string,
    workId?: string,
  ): Promise<MonitoringAllowlistEntryResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringAllowlistRow>(
          workId
            ? `
                SELECT ${SELECT_COLUMNS}
                FROM monitoring_allowlist_entries
                WHERE workspace_id = $1
                  AND (work_id IS NULL OR work_id = $2)
                ORDER BY
                  (work_id IS NOT NULL) DESC,
                  domain ASC,
                  id ASC
              `
            : `
                SELECT ${SELECT_COLUMNS}
                FROM monitoring_allowlist_entries
                WHERE workspace_id = $1
                ORDER BY domain ASC, work_id ASC NULLS FIRST, id ASC
              `,
          workId ? [workspaceId, workId] : [workspaceId],
        );

        return result.rows.map(mapEntry);
      },
    );
  }

  async findById(
    workspaceId: string,
    entryId: string,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringAllowlistRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_allowlist_entries
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, entryId],
        );

        return result.rows[0] ? mapEntry(result.rows[0]) : null;
      },
    );
  }

  async save(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<SaveMonitoringAllowlistEntryResult> {
    return withWorkspaceTransaction(
      this.pool,
      entry.workspaceId,
      async (client) => {
        const inserted = await client.query<MonitoringAllowlistRow>(
          `
            INSERT INTO monitoring_allowlist_entries (
              id,
              workspace_id,
              work_id,
              domain,
              include_subdomains,
              note,
              created_at,
              updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT DO NOTHING
            RETURNING ${SELECT_COLUMNS}
          `,
          [
            entry.id,
            entry.workspaceId,
            entry.workId ?? null,
            entry.domain,
            entry.includeSubdomains,
            entry.note ?? null,
            entry.createdAt,
            entry.updatedAt,
          ],
        );

        if (inserted.rows[0]) {
          return {
            created: true,
            entry: mapEntry(inserted.rows[0]),
          };
        }

        const existing = await client.query<MonitoringAllowlistRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_allowlist_entries
            WHERE workspace_id = $1
              AND work_id IS NOT DISTINCT FROM $2
              AND domain = $3
              AND include_subdomains = $4
          `,
          [
            entry.workspaceId,
            entry.workId ?? null,
            entry.domain,
            entry.includeSubdomains,
          ],
        );

        if (!existing.rows[0]) {
          throw new Error(
            "허용 목록 중복 저장 결과를 복원할 수 없습니다.",
          );
        }

        return {
          created: false,
          entry: mapEntry(existing.rows[0]),
        };
      },
    );
  }

  async update(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    try {
      return await withWorkspaceTransaction(
        this.pool,
        entry.workspaceId,
        async (client) => {
          const result = await client.query<MonitoringAllowlistRow>(
            `
              UPDATE monitoring_allowlist_entries
              SET
                work_id = $3,
                domain = $4,
                include_subdomains = $5,
                note = $6,
                updated_at = $7
              WHERE workspace_id = $1 AND id = $2
              RETURNING ${SELECT_COLUMNS}
            `,
            [
              entry.workspaceId,
              entry.id,
              entry.workId ?? null,
              entry.domain,
              entry.includeSubdomains,
              entry.note ?? null,
              entry.updatedAt,
            ],
          );

          return result.rows[0] ? mapEntry(result.rows[0]) : null;
        },
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new DomainConflictError(
          "같은 범위의 허용 규칙이 이미 있습니다.",
        );
      }

      throw error;
    }
  }
}

function mapEntry(
  row: MonitoringAllowlistRow,
): MonitoringAllowlistEntryResponse {
  const entry: MonitoringAllowlistEntryResponse = {
    createdAt: toIsoString(row.created_at),
    domain: row.domain,
    id: row.id,
    includeSubdomains: row.include_subdomains,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
  };

  if (row.note) {
    entry.note = row.note;
  }

  if (row.work_id) {
    entry.workId = row.work_id;
  }

  return entry;
}
