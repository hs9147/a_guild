import type { LicenseAcceptanceSnapshot } from "@artist-guild/contracts";
import {
  DomainConflictError,
  type License,
  type LicenseAcceptanceSession,
  type LicenseAcceptanceSessionRepository,
  type LicenseAcceptanceSessionSnapshot,
  type OutboxEvent,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface LicenseAcceptanceSessionRow extends QueryResultRow {
  acceptance_evidence_sha256: null | string;
  accepted_at: Date | null | string;
  accepted_by_email: null | string;
  accepted_by_name: null | string;
  accepted_client_ip: null | string;
  accepted_user_agent: null | string;
  buyer_email: string;
  consent_text: string;
  consent_version: LicenseAcceptanceSessionSnapshot["consentVersion"];
  created_at: Date | string;
  created_by_subject: string;
  expires_at: Date | string;
  id: string;
  license_id: string;
  license_revision_number: number;
  license_snapshot: LicenseAcceptanceSnapshot;
  license_snapshot_sha256: string;
  signature_method: LicenseAcceptanceSessionSnapshot["signatureMethod"];
  status: LicenseAcceptanceSessionSnapshot["status"];
  token_hash: string;
  updated_at: Date | string;
  work_title: string;
  workspace_id: string;
}

export class PostgresLicenseAcceptanceSessionRepository
  implements LicenseAcceptanceSessionRepository
{
  constructor(private readonly pool: Pool) {}

  async create(
    session: LicenseAcceptanceSession,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = session.snapshot();
    try {
      await withWorkspaceTransaction(
        this.pool,
        snapshot.workspaceId,
        async (client) => {
          await client.query(
            `UPDATE license_acceptance_sessions SET
               status = 'expired', updated_at = $4
             WHERE workspace_id = $1 AND license_id = $2
               AND license_revision_number = $3
               AND status = 'pending' AND expires_at <= $4`,
            [
              snapshot.workspaceId,
              snapshot.licenseId,
              snapshot.licenseRevisionNumber,
              snapshot.createdAt,
            ],
          );
          await client.query(
            `INSERT INTO license_acceptance_sessions (
               id, workspace_id, license_id, license_revision_number,
               buyer_email, token_hash, license_snapshot,
               license_snapshot_sha256, work_title, consent_version,
               consent_text, signature_method, status, expires_at,
               acceptance_evidence_sha256, accepted_at, accepted_by_name,
               accepted_by_email, accepted_client_ip, accepted_user_agent,
               created_by_subject, created_at, updated_at
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11,
               $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23
             )`,
            values(snapshot),
          );
          await insertOutboxEvents(client, events);
        },
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DomainConflictError(
          "이 라이선스 리비전에 활성 구매자 수락 세션이 이미 있습니다.",
        );
      }
      throw error;
    }
  }

  findAllByLicense(workspaceId: string, licenseId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseAcceptanceSessionRow>(
        `SELECT * FROM license_acceptance_sessions
         WHERE workspace_id = $1 AND license_id = $2
         ORDER BY created_at DESC, id DESC`,
        [workspaceId, licenseId],
      );
      return result.rows.map(mapSession);
    });
  }

  findById(workspaceId: string, sessionId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseAcceptanceSessionRow>(
        `SELECT * FROM license_acceptance_sessions
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, sessionId],
      );
      return result.rows[0] ? mapSession(result.rows[0]) : null;
    });
  }

  async save(
    session: LicenseAcceptanceSession,
    events: readonly OutboxEvent[] = [],
  ): Promise<LicenseAcceptanceSessionSnapshot> {
    const snapshot = session.snapshot();
    return withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        const current = await client.query<LicenseAcceptanceSessionRow>(
          `SELECT * FROM license_acceptance_sessions
           WHERE workspace_id = $1 AND id = $2 FOR UPDATE`,
          [snapshot.workspaceId, snapshot.id],
        );
        const stored = current.rows[0];
        if (!stored) {
          throw new Error("라이선스 수락 세션 저장 대상을 찾을 수 없습니다.");
        }
        if (stored.status === snapshot.status) return mapSession(stored);
        const updated = await client.query<LicenseAcceptanceSessionRow>(
          `UPDATE license_acceptance_sessions SET status = $3, updated_at = $4
           WHERE workspace_id = $1 AND id = $2 AND status = 'pending'
           RETURNING *`,
          [snapshot.workspaceId, snapshot.id, snapshot.status, snapshot.updatedAt],
        );
        if (!updated.rows[0]) {
          throw new DomainConflictError(
            "라이선스 수락 세션이 더 이상 변경 가능한 상태가 아닙니다.",
          );
        }
        await insertOutboxEvents(client, events);
        return mapSession(updated.rows[0]);
      },
    );
  }

  async accept(
    session: LicenseAcceptanceSession,
    license: License,
    events: readonly OutboxEvent[],
  ): Promise<LicenseAcceptanceSessionSnapshot> {
    const snapshot = session.snapshot();
    const licenseSnapshot = license.snapshot();
    return withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        const current = await client.query<LicenseAcceptanceSessionRow>(
          `SELECT * FROM license_acceptance_sessions
           WHERE workspace_id = $1 AND id = $2 FOR UPDATE`,
          [snapshot.workspaceId, snapshot.id],
        );
        const stored = current.rows[0];
        if (!stored) {
          throw new Error("라이선스 수락 세션을 찾을 수 없습니다.");
        }
        if (stored.status === "accepted") return mapSession(stored);
        if (stored.status !== "pending") {
          throw new DomainConflictError(
            "라이선스 수락 세션이 더 이상 완료 가능한 상태가 아닙니다.",
          );
        }
        const acceptedLicense = await client.query(
          `UPDATE licenses SET
             status = 'accepted', accepted_at = $4,
             accepted_by_subject = $5, updated_at = $4
           WHERE workspace_id = $1 AND id = $2
             AND revision_number = $3 AND status = 'issued'
           RETURNING id`,
          [
            licenseSnapshot.workspaceId,
            licenseSnapshot.id,
            licenseSnapshot.revisionNumber,
            licenseSnapshot.acceptedAt,
            licenseSnapshot.acceptedBySubject,
          ],
        );
        if (acceptedLicense.rowCount !== 1) {
          throw new DomainConflictError(
            "라이선스가 더 이상 구매자 수락 가능한 상태가 아닙니다.",
          );
        }
        const updated = await client.query<LicenseAcceptanceSessionRow>(
          `UPDATE license_acceptance_sessions SET
             status = 'accepted', acceptance_evidence_sha256 = $3,
             accepted_at = $4, accepted_by_name = $5,
             accepted_by_email = $6, accepted_client_ip = $7,
             accepted_user_agent = $8, updated_at = $4
           WHERE workspace_id = $1 AND id = $2 AND status = 'pending'
             AND expires_at > $4
           RETURNING *`,
          [
            snapshot.workspaceId,
            snapshot.id,
            snapshot.acceptanceEvidenceSha256,
            snapshot.acceptedAt,
            snapshot.acceptedByName,
            snapshot.acceptedByEmail,
            snapshot.acceptedClientIp,
            snapshot.acceptedUserAgent,
          ],
        );
        if (!updated.rows[0]) {
          throw new DomainConflictError("라이선스 수락 세션이 만료되었습니다.");
        }
        await insertOutboxEvents(client, events);
        return mapSession(updated.rows[0]);
      },
    );
  }
}

function values(snapshot: LicenseAcceptanceSessionSnapshot): unknown[] {
  return [
    snapshot.id,
    snapshot.workspaceId,
    snapshot.licenseId,
    snapshot.licenseRevisionNumber,
    snapshot.buyerEmail,
    snapshot.tokenHash,
    JSON.stringify(snapshot.licenseSnapshot),
    snapshot.licenseSnapshotSha256,
    snapshot.workTitle,
    snapshot.consentVersion,
    snapshot.consentText,
    snapshot.signatureMethod,
    snapshot.status,
    snapshot.expiresAt,
    snapshot.acceptanceEvidenceSha256 ?? null,
    snapshot.acceptedAt ?? null,
    snapshot.acceptedByName ?? null,
    snapshot.acceptedByEmail ?? null,
    snapshot.acceptedClientIp ?? null,
    snapshot.acceptedUserAgent ?? null,
    snapshot.createdBySubject,
    snapshot.createdAt,
    snapshot.updatedAt,
  ];
}

function mapSession(
  row: LicenseAcceptanceSessionRow,
): LicenseAcceptanceSessionSnapshot {
  return {
    buyerEmail: row.buyer_email,
    consentText: row.consent_text,
    consentVersion: row.consent_version,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    expiresAt: toIsoString(row.expires_at),
    id: row.id,
    licenseId: row.license_id,
    licenseRevisionNumber: row.license_revision_number,
    licenseSnapshot: structuredClone(row.license_snapshot),
    licenseSnapshotSha256: row.license_snapshot_sha256,
    signatureMethod: row.signature_method,
    status: row.status,
    tokenHash: row.token_hash,
    updatedAt: toIsoString(row.updated_at),
    workTitle: row.work_title,
    workspaceId: row.workspace_id,
    ...(row.acceptance_evidence_sha256
      ? { acceptanceEvidenceSha256: row.acceptance_evidence_sha256 }
      : {}),
    ...(row.accepted_at ? { acceptedAt: toIsoString(row.accepted_at) } : {}),
    ...(row.accepted_by_email
      ? { acceptedByEmail: row.accepted_by_email }
      : {}),
    ...(row.accepted_by_name ? { acceptedByName: row.accepted_by_name } : {}),
    ...(row.accepted_client_ip
      ? { acceptedClientIp: row.accepted_client_ip }
      : {}),
    ...(row.accepted_user_agent
      ? { acceptedUserAgent: row.accepted_user_agent }
      : {}),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: unknown }).code === "23505",
  );
}
