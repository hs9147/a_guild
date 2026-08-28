import type {
  WorkspaceMembershipResponse,
  WorkspaceMembershipView,
  WorkspaceResponse,
  WorkspaceRole,
  WorkspaceStatus,
} from "@artist-guild/contracts";
import {
  DomainConflictError,
  type WorkspaceRepository,
} from "@artist-guild/domain";
import type { Pool } from "pg";

interface WorkspaceRow {
  party_ref: string;
  created_at: Date;
  created_by_subject: string;
  deleted_at: Date | null;
  deletion_request_id: string | null;
  id: string;
  name: string;
  status: WorkspaceStatus;
  updated_at: Date;
}

interface MembershipRow {
  created_at: Date;
  role: WorkspaceRole;
  subject: string;
  updated_at: Date;
  workspace_id: string;
}

interface WorkspaceMembershipRow extends WorkspaceRow {
  membership_created_at: Date;
  membership_role: WorkspaceRole;
  membership_subject: string;
  membership_updated_at: Date;
}

export class PostgresWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly pool: Pool) {}

  async create(
    workspace: WorkspaceResponse,
    ownerMembership: WorkspaceMembershipResponse,
  ): Promise<void> {
    const client = await this.pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        `
          INSERT INTO workspaces (
            id,
            name,
            party_ref,
            created_by_subject,
            created_at,
            updated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          workspace.id,
          workspace.name,
          workspace.partyRef,
          workspace.createdBySubject,
          workspace.createdAt,
          workspace.updatedAt,
        ],
      );
      await client.query(
        `
          INSERT INTO workspace_memberships (
            workspace_id,
            subject,
            role,
            created_at,
            updated_at
          )
          VALUES ($1, $2, $3, $4, $5)
        `,
        [
          ownerMembership.workspaceId,
          ownerMembership.subject,
          ownerMembership.role,
          ownerMembership.createdAt,
          ownerMembership.updatedAt,
        ],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findById(workspaceId: string): Promise<WorkspaceResponse | null> {
    const result = await this.pool.query<WorkspaceRow>(
      `
        SELECT id, name, party_ref, created_by_subject, status, deletion_request_id,
          deleted_at, created_at, updated_at
        FROM workspaces
        WHERE id = $1
      `,
      [workspaceId],
    );

    return result.rows[0] ? mapWorkspace(result.rows[0]) : null;
  }

  async findMembership(
    workspaceId: string,
    subject: string,
  ): Promise<WorkspaceMembershipResponse | null> {
    const result = await this.pool.query<MembershipRow>(
      `
        SELECT workspace_id, subject, role, created_at, updated_at
        FROM workspace_memberships
        WHERE workspace_id = $1 AND subject = $2
      `,
      [workspaceId, subject],
    );

    return result.rows[0] ? mapMembership(result.rows[0]) : null;
  }

  async deleteMembership(workspaceId: string, subject: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM workspace_memberships
       WHERE workspace_id = $1 AND subject = $2 AND role <> 'owner'`,
      [workspaceId, subject],
    );
    return result.rowCount === 1;
  }

  async listBySubject(
    subject: string,
  ): Promise<WorkspaceMembershipView[]> {
    const result = await this.pool.query<WorkspaceMembershipRow>(
      `
        SELECT
          w.id,
          w.name,
          w.party_ref,
          w.created_by_subject,
          w.status,
          w.deletion_request_id,
          w.deleted_at,
          w.created_at,
          w.updated_at,
          m.subject AS membership_subject,
          m.role AS membership_role,
          m.created_at AS membership_created_at,
          m.updated_at AS membership_updated_at
        FROM workspace_memberships m
        INNER JOIN workspaces w ON w.id = m.workspace_id
        WHERE m.subject = $1
        ORDER BY w.updated_at DESC, w.id ASC
      `,
      [subject],
    );

    return result.rows.map((row) => ({
      membership: {
        createdAt: row.membership_created_at.toISOString(),
        role: row.membership_role,
        subject: row.membership_subject,
        updatedAt: row.membership_updated_at.toISOString(),
        workspaceId: row.id,
      },
      workspace: mapWorkspace(row),
    }));
  }

  async listMemberships(
    workspaceId: string,
  ): Promise<WorkspaceMembershipResponse[]> {
    const result = await this.pool.query<MembershipRow>(
      `
        SELECT workspace_id, subject, role, created_at, updated_at
        FROM workspace_memberships
        WHERE workspace_id = $1
        ORDER BY created_at ASC, subject ASC
      `,
      [workspaceId],
    );

    return result.rows.map(mapMembership);
  }

  async saveMembership(
    membership: WorkspaceMembershipResponse,
  ): Promise<void> {
    await this.pool.query(
      `
        INSERT INTO workspace_memberships (
          workspace_id,
          subject,
          role,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (workspace_id, subject)
        DO UPDATE SET
          role = EXCLUDED.role,
          updated_at = EXCLUDED.updated_at
      `,
      [
        membership.workspaceId,
        membership.subject,
        membership.role,
        membership.createdAt,
        membership.updatedAt,
      ],
    );
  }

  async transferOwnership(input: {
    at: string;
    currentOwnerSubject: string;
    newOwnerSubject: string;
    workspaceId: string;
  }): Promise<{
    newOwner: WorkspaceMembershipResponse;
    previousOwner: WorkspaceMembershipResponse;
  }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`workspace-owner:${input.workspaceId}`],
      );
      const locked = await client.query<MembershipRow>(
        `SELECT workspace_id, subject, role, created_at, updated_at
         FROM workspace_memberships
         WHERE workspace_id = $1 AND subject = ANY($2::text[])
         ORDER BY subject FOR UPDATE`,
        [input.workspaceId, [input.currentOwnerSubject, input.newOwnerSubject]],
      );
      const current = locked.rows.find(
        (row) => row.subject === input.currentOwnerSubject,
      );
      const next = locked.rows.find(
        (row) => row.subject === input.newOwnerSubject,
      );
      if (!current || current.role !== "owner" || !next || next.role === "owner") {
        throw new DomainConflictError("소유권 이전 중 멤버십 상태가 변경되었습니다.");
      }
      const previousResult = await client.query<MembershipRow>(
        `UPDATE workspace_memberships SET role = 'admin', updated_at = $4
         WHERE workspace_id = $1 AND subject = $2 AND role = $3
         RETURNING workspace_id, subject, role, created_at, updated_at`,
        [input.workspaceId, input.currentOwnerSubject, "owner", input.at],
      );
      const nextResult = await client.query<MembershipRow>(
        `UPDATE workspace_memberships SET role = 'owner', updated_at = $3
         WHERE workspace_id = $1 AND subject = $2 AND role <> 'owner'
         RETURNING workspace_id, subject, role, created_at, updated_at`,
        [input.workspaceId, input.newOwnerSubject, input.at],
      );
      if (previousResult.rowCount !== 1 || nextResult.rowCount !== 1) {
        throw new DomainConflictError("소유권 이전 중 멤버십 상태가 변경되었습니다.");
      }
      await client.query("COMMIT");
      return {
        newOwner: mapMembership(nextResult.rows[0]!),
        previousOwner: mapMembership(previousResult.rows[0]!),
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async setDeletionLifecycle(
    workspaceId: string,
    status: WorkspaceStatus,
    requestId: string | undefined,
    at: string,
  ): Promise<void> {
    await this.pool.query(
      `
        UPDATE workspaces
        SET status = $2,
          deletion_request_id = $3,
          deleted_at = CASE WHEN $2 = 'deleted' THEN $4::timestamptz ELSE NULL END,
          updated_at = $4
        WHERE id = $1
      `,
      [workspaceId, status, requestId ?? null, at],
    );
  }
}

function mapWorkspace(row: WorkspaceRow): WorkspaceResponse {
  return {
    createdAt: row.created_at.toISOString(),
    createdBySubject: row.created_by_subject,
    id: row.id,
    name: row.name,
    partyRef: row.party_ref,
    status: row.status,
    updatedAt: row.updated_at.toISOString(),
    ...(row.deletion_request_id
      ? { deletionRequestId: row.deletion_request_id }
      : {}),
    ...(row.deleted_at ? { deletedAt: row.deleted_at.toISOString() } : {}),
  };
}

function mapMembership(row: MembershipRow): WorkspaceMembershipResponse {
  return {
    createdAt: row.created_at.toISOString(),
    role: row.role,
    subject: row.subject,
    updatedAt: row.updated_at.toISOString(),
    workspaceId: row.workspace_id,
  };
}
