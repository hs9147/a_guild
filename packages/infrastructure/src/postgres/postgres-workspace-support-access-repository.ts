import {
  DomainConflictError,
} from "@artist-guild/domain";
import type {
  OutboxEvent,
  WorkspaceSupportAccessGrant,
  WorkspaceSupportAccessGrantSnapshot,
  WorkspaceSupportAccessRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface GrantRow extends QueryResultRow {
  created_at: Date;
  created_by_subject: string;
  expires_at: Date;
  id: string;
  reason: string;
  revoked_at: Date | null;
  revoked_by_subject: string | null;
  status: WorkspaceSupportAccessGrantSnapshot["status"];
  support_subject: string;
  updated_at: Date;
  workspace_id: string;
}

const COLUMNS = `
  id, workspace_id, support_subject, reason, status, created_by_subject,
  created_at, expires_at, revoked_at, revoked_by_subject, updated_at
`;

export class PostgresWorkspaceSupportAccessRepository
  implements WorkspaceSupportAccessRepository
{
  constructor(private readonly pool: Pool) {}

  async create(grant: WorkspaceSupportAccessGrant, events: readonly OutboxEvent[]): Promise<void> {
    const snapshot = grant.snapshot();
    await withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      await client.query(
        `INSERT INTO workspace_support_access_grants (
           id, workspace_id, support_subject, reason, status, created_by_subject,
           created_at, expires_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [snapshot.id, snapshot.workspaceId, snapshot.supportSubject, snapshot.reason,
          snapshot.status, snapshot.createdBySubject, snapshot.createdAt,
          snapshot.expiresAt, snapshot.updatedAt],
      );
      await insertOutboxEvents(client, events);
    });
  }

  async findActiveByWorkspaceAndSubject(
    workspaceId: string,
    subject: string,
    now: string,
  ): Promise<WorkspaceSupportAccessGrantSnapshot | null> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<GrantRow>(
        `SELECT ${COLUMNS} FROM workspace_support_access_grants
         WHERE workspace_id = $1 AND support_subject = $2 AND status = 'active'
           AND expires_at > $3::timestamptz
         ORDER BY expires_at DESC, id DESC LIMIT 1`,
        [workspaceId, subject, now],
      );
      return result.rows[0] ? mapGrant(result.rows[0]) : null;
    });
  }

  async findById(workspaceId: string, grantId: string): Promise<WorkspaceSupportAccessGrantSnapshot | null> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<GrantRow>(
        `SELECT ${COLUMNS} FROM workspace_support_access_grants
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, grantId],
      );
      return result.rows[0] ? mapGrant(result.rows[0]) : null;
    });
  }

  async listByWorkspace(workspaceId: string): Promise<WorkspaceSupportAccessGrantSnapshot[]> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<GrantRow>(
        `SELECT ${COLUMNS} FROM workspace_support_access_grants
         WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC`,
        [workspaceId],
      );
      return result.rows.map(mapGrant);
    });
  }

  async save(grant: WorkspaceSupportAccessGrant, events: readonly OutboxEvent[]): Promise<WorkspaceSupportAccessGrantSnapshot> {
    const snapshot = grant.snapshot();
    return withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      const result = await client.query<GrantRow>(
        `UPDATE workspace_support_access_grants
         SET status = $3, revoked_at = $4, revoked_by_subject = $5, updated_at = $6
         WHERE workspace_id = $1 AND id = $2 AND status = 'active'
         RETURNING ${COLUMNS}`,
        [snapshot.workspaceId, snapshot.id, snapshot.status, snapshot.revokedAt ?? null,
          snapshot.revokedBySubject ?? null, snapshot.updatedAt],
      );
      if (result.rowCount !== 1) {
        throw new DomainConflictError("Support 접근 승인이 이미 처리되었습니다.");
      }
      await insertOutboxEvents(client, events);
      return mapGrant(result.rows[0]!);
    });
  }
}

function mapGrant(row: GrantRow): WorkspaceSupportAccessGrantSnapshot {
  return {
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    expiresAt: toIsoString(row.expires_at),
    id: row.id,
    reason: row.reason,
    status: row.status,
    supportSubject: row.support_subject,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.revoked_at ? { revokedAt: toIsoString(row.revoked_at) } : {}),
    ...(row.revoked_by_subject ? { revokedBySubject: row.revoked_by_subject } : {}),
  };
}
