import type {
  WorkspaceEmailInvitationDeliveryResponse,
  WorkspaceMembershipResponse,
} from "@artist-guild/contracts";
import {
  DomainConflictError,
  type OutboxEvent,
  type WorkspaceEmailInvitation,
  type WorkspaceEmailInvitationRepository,
  type WorkspaceEmailInvitationSnapshot,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface InvitationRow extends QueryResultRow {
  accepted_at: Date | null;
  accepted_by_email: null | string;
  accepted_by_subject: null | string;
  created_at: Date;
  created_by_subject: string;
  email: string;
  expires_at: Date;
  id: string;
  role: WorkspaceEmailInvitationSnapshot["role"];
  status: WorkspaceEmailInvitationSnapshot["status"];
  token_hash: string;
  updated_at: Date;
  workspace_id: string;
}

interface DeliveryRow extends QueryResultRow {
  attempt_number: number;
  attempted_at: Date | string;
  failure_code: null | string;
  failure_message: null | string;
  id: string;
  invitation_id: string;
  provider: string;
  provider_message_id: null | string;
  sent_at: Date | string | null;
  status: WorkspaceEmailInvitationDeliveryResponse["status"];
  updated_at: Date | string;
  workspace_id: string;
}

const COLUMNS = `
  id, workspace_id, email, role, token_hash, status, created_by_subject,
  created_at, expires_at, accepted_at, accepted_by_subject, accepted_by_email,
  updated_at
`;

export class PostgresWorkspaceEmailInvitationRepository
  implements WorkspaceEmailInvitationRepository
{
  constructor(private readonly pool: Pool) {}

  async beginDelivery(
    input: {
      attemptedAt: string;
      deliveryId: string;
      invitationId: string;
      provider: string;
      workspaceId: string;
    },
    event: OutboxEvent,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [JSON.stringify([input.workspaceId, input.invitationId, "delivery"])],
      );
      const invitation = await client.query(
        `SELECT id FROM workspace_email_invitations
         WHERE workspace_id = $1 AND id = $2 AND status = 'pending'
           AND expires_at > $3::timestamptz`,
        [input.workspaceId, input.invitationId, input.attemptedAt],
      );
      if (invitation.rowCount !== 1) {
        throw new DomainConflictError(
          "대기 중인 작업공간 이메일 초대를 찾을 수 없습니다.",
        );
      }
      const attempt = await client.query<{ value: number }>(
        `SELECT COALESCE(MAX(attempt_number), 0)::integer + 1 AS value
         FROM workspace_email_invitation_deliveries
         WHERE workspace_id = $1 AND invitation_id = $2`,
        [input.workspaceId, input.invitationId],
      );
      const result = await client.query<DeliveryRow>(
        `INSERT INTO workspace_email_invitation_deliveries (
           id, workspace_id, invitation_id, attempt_number, provider,
           status, attempted_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,'sending',$6,$6)
         RETURNING *`,
        [
          input.deliveryId,
          input.workspaceId,
          input.invitationId,
          attempt.rows[0]?.value ?? 1,
          input.provider,
          input.attemptedAt,
        ],
      );
      await insertOutboxEvents(client, [event]);
      return mapDelivery(result.rows[0]!);
    });
  }

  async completeDelivery(
    input: {
      deliveryId: string;
      providerMessageId: string;
      sentAt: string;
      workspaceId: string;
    },
    event: OutboxEvent,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const result = await client.query<DeliveryRow>(
        `UPDATE workspace_email_invitation_deliveries
         SET status = 'sent', provider_message_id = $3,
             sent_at = $4, updated_at = $4
         WHERE workspace_id = $1 AND id = $2 AND status = 'sending'
         RETURNING *`,
        [input.workspaceId, input.deliveryId, input.providerMessageId, input.sentAt],
      );
      if (result.rowCount !== 1) {
        throw new DomainConflictError(
          "처리 중인 작업공간 이메일 초대 전달을 찾을 수 없습니다.",
        );
      }
      await insertOutboxEvents(client, [event]);
      return mapDelivery(result.rows[0]!);
    });
  }

  async failDelivery(
    input: {
      deliveryId: string;
      failureCode: string;
      failureMessage: string;
      failedAt: string;
      workspaceId: string;
    },
    event: OutboxEvent,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const result = await client.query<DeliveryRow>(
        `UPDATE workspace_email_invitation_deliveries
         SET status = 'failed', failure_code = $3,
             failure_message = $4, updated_at = $5
         WHERE workspace_id = $1 AND id = $2 AND status = 'sending'
         RETURNING *`,
        [
          input.workspaceId,
          input.deliveryId,
          input.failureCode,
          input.failureMessage,
          input.failedAt,
        ],
      );
      if (result.rowCount !== 1) {
        throw new DomainConflictError(
          "처리 중인 작업공간 이메일 초대 전달을 찾을 수 없습니다.",
        );
      }
      await insertOutboxEvents(client, [event]);
      return mapDelivery(result.rows[0]!);
    });
  }

  async listDeliveries(workspaceId: string, invitationId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeliveryRow>(
        `SELECT * FROM workspace_email_invitation_deliveries
         WHERE workspace_id = $1 AND invitation_id = $2
         ORDER BY attempt_number ASC`,
        [workspaceId, invitationId],
      );
      return result.rows.map(mapDelivery);
    });
  }

  async create(invitation: WorkspaceEmailInvitation, events: readonly OutboxEvent[]): Promise<void> {
    const snapshot = invitation.snapshot();
    await withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      await client.query(
        `INSERT INTO workspace_email_invitations (
           id, workspace_id, email, role, token_hash, status, created_by_subject,
           created_at, expires_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          snapshot.id, snapshot.workspaceId, snapshot.email, snapshot.role,
          snapshot.tokenHash, snapshot.status, snapshot.createdBySubject,
          snapshot.createdAt, snapshot.expiresAt, snapshot.updatedAt,
        ],
      );
      await insertOutboxEvents(client, events);
    });
  }

  async findAllByWorkspace(workspaceId: string): Promise<WorkspaceEmailInvitationSnapshot[]> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<InvitationRow>(
        `SELECT ${COLUMNS} FROM workspace_email_invitations
         WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC`,
        [workspaceId],
      );
      return result.rows.map(mapInvitation);
    });
  }

  async findById(workspaceId: string, invitationId: string): Promise<WorkspaceEmailInvitationSnapshot | null> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<InvitationRow>(
        `SELECT ${COLUMNS} FROM workspace_email_invitations
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, invitationId],
      );
      return result.rows[0] ? mapInvitation(result.rows[0]) : null;
    });
  }

  async save(invitation: WorkspaceEmailInvitation, events: readonly OutboxEvent[]): Promise<WorkspaceEmailInvitationSnapshot> {
    const snapshot = invitation.snapshot();
    return withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      const result = await client.query<InvitationRow>(
        `UPDATE workspace_email_invitations
         SET status = $3, updated_at = $4
         WHERE workspace_id = $1 AND id = $2 AND status = 'pending'
         RETURNING ${COLUMNS}`,
        [snapshot.workspaceId, snapshot.id, snapshot.status, snapshot.updatedAt],
      );
      if (result.rowCount !== 1) throw new DomainConflictError("작업공간 이메일 초대가 이미 처리되었습니다.");
      await insertOutboxEvents(client, events);
      return mapInvitation(result.rows[0]!);
    });
  }

  async accept(
    invitation: WorkspaceEmailInvitation,
    membership: WorkspaceMembershipResponse,
    events: readonly OutboxEvent[],
  ): Promise<WorkspaceEmailInvitationSnapshot> {
    const snapshot = invitation.snapshot();
    return withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      const updated = await client.query<InvitationRow>(
        `UPDATE workspace_email_invitations
         SET status = 'accepted', accepted_at = $3, accepted_by_subject = $4,
             accepted_by_email = $5, updated_at = $3
         WHERE workspace_id = $1 AND id = $2 AND status = 'pending'
           AND expires_at > $3::timestamptz
         RETURNING ${COLUMNS}`,
        [snapshot.workspaceId, snapshot.id, snapshot.acceptedAt, snapshot.acceptedBySubject, snapshot.acceptedByEmail],
      );
      if (updated.rowCount !== 1) throw new DomainConflictError("작업공간 이메일 초대가 이미 처리되었거나 만료되었습니다.");
      await client.query(
        `INSERT INTO workspace_memberships (workspace_id, subject, role, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (workspace_id, subject) DO NOTHING`,
        [membership.workspaceId, membership.subject, membership.role, membership.createdAt, membership.updatedAt],
      );
      await insertOutboxEvents(client, events);
      return mapInvitation(updated.rows[0]!);
    });
  }
}

function mapInvitation(row: InvitationRow): WorkspaceEmailInvitationSnapshot {
  return {
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    email: row.email,
    expiresAt: toIsoString(row.expires_at),
    id: row.id,
    role: row.role,
    status: row.status,
    tokenHash: row.token_hash,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.accepted_at ? { acceptedAt: toIsoString(row.accepted_at) } : {}),
    ...(row.accepted_by_email ? { acceptedByEmail: row.accepted_by_email } : {}),
    ...(row.accepted_by_subject ? { acceptedBySubject: row.accepted_by_subject } : {}),
  };
}

function mapDelivery(
  row: DeliveryRow,
): WorkspaceEmailInvitationDeliveryResponse {
  return {
    attemptNumber: row.attempt_number,
    attemptedAt: toIsoString(row.attempted_at),
    id: row.id,
    invitationId: row.invitation_id,
    provider: row.provider,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.failure_code ? { failureCode: row.failure_code } : {}),
    ...(row.failure_message ? { failureMessage: row.failure_message } : {}),
    ...(row.provider_message_id
      ? { providerMessageId: row.provider_message_id }
      : {}),
    ...(row.sent_at ? { sentAt: toIsoString(row.sent_at) } : {}),
  };
}
