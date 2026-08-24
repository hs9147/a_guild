import type {
  ClaimDueWorkspaceRetentionExpirationsInput,
  ClaimedWorkspaceRetentionExpiration,
  OutboxEvent,
  WorkspaceRetentionExpirationObject,
  WorkspaceRetentionExpirationRepository,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface DeletedWorkspaceRow extends QueryResultRow {
  deletion_request_id: string;
  id: string;
}

interface ClaimedRow extends QueryResultRow {
  request_id: string;
  retained_until: Date | string;
  work_id: string;
  workspace_id: string;
}

interface ObjectRow extends QueryResultRow {
  attempts: number;
  last_error: string | null;
  object_key: string;
  status: WorkspaceRetentionExpirationObject["status"];
  store_kind: WorkspaceRetentionExpirationObject["storeKind"];
  updated_at: Date | string;
}

export class PostgresWorkspaceRetentionExpirationRepository
  implements WorkspaceRetentionExpirationRepository
{
  constructor(private readonly pool: Pool) {}

  async claimDueRetentionExpirations(
    input: ClaimDueWorkspaceRetentionExpirationsInput,
  ): Promise<ClaimedWorkspaceRetentionExpiration[]> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1) {
      throw new Error("보존 만료 claim limit이 올바르지 않습니다.");
    }
    const workspaces = await this.pool.query<DeletedWorkspaceRow>(
      `SELECT id, deletion_request_id
       FROM workspaces
       WHERE status = 'deleted' AND deletion_request_id IS NOT NULL
       ORDER BY id`,
    );
    const claimed: ClaimedWorkspaceRetentionExpiration[] = [];
    for (const workspace of workspaces.rows) {
      const remaining = input.limit - claimed.length;
      await withWorkspaceTransaction(this.pool, workspace.id, async (client) => {
        await ensureExpirations(
          client,
          workspace.id,
          workspace.deletion_request_id,
          input,
        );
        if (remaining <= 0) return;
        const result = await client.query<ClaimedRow>(
          `WITH candidates AS (
             SELECT workspace_id, request_id, work_id
             FROM workspace_retention_expirations
             WHERE workspace_id = $1 AND retained_until <= $2
               AND (
                 status = 'pending' OR
                 (status = 'failed' AND updated_at <= $3) OR
                 (status = 'executing' AND claimed_until <= $2)
               )
               AND (claimed_until IS NULL OR claimed_until <= $2)
             ORDER BY retained_until, updated_at, request_id, work_id
             FOR UPDATE SKIP LOCKED
             LIMIT $4
           )
           UPDATE workspace_retention_expirations expiration SET
             status = 'executing', attempts = expiration.attempts + 1,
             started_at = $2, last_error = NULL,
             claimed_by = $5, claimed_until = $6, updated_at = $2
           FROM candidates
           WHERE expiration.workspace_id = candidates.workspace_id
             AND expiration.request_id = candidates.request_id
             AND expiration.work_id = candidates.work_id
           RETURNING expiration.workspace_id, expiration.request_id,
             expiration.work_id, expiration.retained_until`,
          [
            workspace.id,
            input.now,
            input.failedBefore,
            remaining,
            input.workerId,
            input.claimedUntil,
          ],
        );
        claimed.push(...result.rows.map((row) => ({
          claimOwner: input.workerId,
          requestId: row.request_id,
          retainedUntil: toIsoString(row.retained_until),
          workId: row.work_id,
          workspaceId: row.workspace_id,
        })));
      });
      if (claimed.length >= input.limit) break;
    }
    return claimed;
  }

  async listRetentionExpirationObjects(
    claim: ClaimedWorkspaceRetentionExpiration,
  ): Promise<WorkspaceRetentionExpirationObject[]> {
    return withWorkspaceTransaction(this.pool, claim.workspaceId, async (client) => {
      await requireClaim(client, claim);
      const result = await client.query<ObjectRow>(
        `SELECT store_kind, object_key, status, attempts, last_error, updated_at
         FROM workspace_retention_expiration_objects
         WHERE workspace_id = $1 AND request_id = $2 AND work_id = $3
         ORDER BY store_kind, object_key`,
        [claim.workspaceId, claim.requestId, claim.workId],
      );
      return result.rows.map((row) => ({
        attempts: row.attempts,
        objectKey: row.object_key,
        status: row.status,
        storeKind: row.store_kind,
        updatedAt: toIsoString(row.updated_at),
        ...(row.last_error ? { lastError: row.last_error } : {}),
      }));
    });
  }

  markRetentionExpirationObjectDeleted(
    claim: ClaimedWorkspaceRetentionExpiration,
    object: Pick<WorkspaceRetentionExpirationObject, "objectKey" | "storeKind">,
    deletedAt: string,
  ): Promise<void> {
    return this.updateObject(claim, object, "deleted", null, deletedAt);
  }

  markRetentionExpirationObjectFailed(
    claim: ClaimedWorkspaceRetentionExpiration,
    object: Pick<WorkspaceRetentionExpirationObject, "objectKey" | "storeKind">,
    error: string,
    failedAt: string,
  ): Promise<void> {
    return this.updateObject(claim, object, "failed", error, failedAt);
  }

  async failRetentionExpiration(
    claim: ClaimedWorkspaceRetentionExpiration,
    error: string,
    failedAt: string,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, claim.workspaceId, async (client) => {
      const result = await client.query(
        `UPDATE workspace_retention_expirations SET
           status = 'failed', last_error = $5, claimed_by = NULL,
           claimed_until = NULL, updated_at = $6
         WHERE workspace_id = $1 AND request_id = $2 AND work_id = $3
           AND status = 'executing' AND claimed_by = $4`,
        [
          claim.workspaceId,
          claim.requestId,
          claim.workId,
          claim.claimOwner,
          error,
          failedAt,
        ],
      );
      if (result.rowCount !== 1) throw lostClaim();
    });
  }

  async completeRetentionExpiration(
    claim: ClaimedWorkspaceRetentionExpiration,
    completedAt: string,
    event: OutboxEvent,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, claim.workspaceId, async (client) => {
      await requireClaim(client, claim);
      const remaining = await client.query<{ count: string } & QueryResultRow>(
        `SELECT count(*)::text AS count
         FROM workspace_retention_expiration_objects
         WHERE workspace_id = $1 AND request_id = $2 AND work_id = $3
           AND status <> 'deleted'`,
        [claim.workspaceId, claim.requestId, claim.workId],
      );
      if (remaining.rows[0]?.count !== "0") {
        throw new Error("보존 만료 객체 파기가 아직 완료되지 않았습니다.");
      }
      await deleteRetainedWork(client, claim.workspaceId, claim.workId);
      const result = await client.query(
        `UPDATE workspace_retention_expirations SET
           status = 'completed', completed_at = $5, last_error = NULL,
           claimed_by = NULL, claimed_until = NULL, updated_at = $5
         WHERE workspace_id = $1 AND request_id = $2 AND work_id = $3
           AND status = 'executing' AND claimed_by = $4`,
        [
          claim.workspaceId,
          claim.requestId,
          claim.workId,
          claim.claimOwner,
          completedAt,
        ],
      );
      if (result.rowCount !== 1) throw lostClaim();
      await insertOutboxEvents(client, [event]);
    });
  }

  private async updateObject(
    claim: ClaimedWorkspaceRetentionExpiration,
    object: Pick<WorkspaceRetentionExpirationObject, "objectKey" | "storeKind">,
    status: "deleted" | "failed",
    error: string | null,
    at: string,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, claim.workspaceId, async (client) => {
      const result = await client.query(
        `UPDATE workspace_retention_expiration_objects object SET
           status = $6, attempts = object.attempts + 1,
           last_error = $7, updated_at = $8
         WHERE object.workspace_id = $1 AND object.request_id = $2
           AND object.work_id = $3 AND object.store_kind = $4
           AND object.object_key = $5 AND object.status <> 'deleted'
           AND EXISTS (
             SELECT 1 FROM workspace_retention_expirations expiration
             WHERE expiration.workspace_id = object.workspace_id
               AND expiration.request_id = object.request_id
               AND expiration.work_id = object.work_id
               AND expiration.status = 'executing'
               AND expiration.claimed_by = $9
           )`,
        [
          claim.workspaceId,
          claim.requestId,
          claim.workId,
          object.storeKind,
          object.objectKey,
          status,
          error,
          at,
          claim.claimOwner,
        ],
      );
      if (result.rowCount !== 1) throw lostClaim();
    });
  }
}

async function ensureExpirations(
  client: PoolClient,
  workspaceId: string,
  requestId: string,
  input: ClaimDueWorkspaceRetentionExpirationsInput,
): Promise<void> {
  const configured = await client.query<{
    active_license_retention_days: number;
    evidence_package_retention_days: number;
    license_document_retention_days: number;
    version: string;
  }>(
    `SELECT version, active_license_retention_days,
       evidence_package_retention_days, license_document_retention_days
     FROM workspace_retention_policies
     WHERE workspace_id = $1 ORDER BY revision DESC LIMIT 1`,
    [workspaceId],
  );
  const policy = configured.rows[0]
    ? {
        activeLicenseRetentionDays:
          configured.rows[0].active_license_retention_days,
        evidencePackageRetentionDays:
          configured.rows[0].evidence_package_retention_days,
        licenseDocumentRetentionDays:
          configured.rows[0].license_document_retention_days,
        version: configured.rows[0].version,
      }
    : input.policy;
  await client.query(
    `WITH anchors AS (
       SELECT w.id AS work_id,
         (
           SELECT max(ep.created_at) + $5::integer * interval '1 day'
           FROM evidence_packages ep
           WHERE ep.workspace_id = w.workspace_id AND ep.work_id = w.id
         ) AS evidence_package_deadline,
         (
           SELECT max(ld.created_at) + $6::integer * interval '1 day'
           FROM license_documents ld
           WHERE ld.workspace_id = w.workspace_id AND ld.work_id = w.id
         ) AS license_document_deadline,
         (
           SELECT max(GREATEST(
             l.valid_until,
             coalesce(l.accepted_at, l.issued_at, l.created_at)
           )) + $7::integer * interval '1 day'
           FROM licenses l
           WHERE l.workspace_id = w.workspace_id AND l.work_id = w.id
             AND l.status IN ('issued', 'accepted')
         ) AS active_license_deadline
       FROM works w
       WHERE w.workspace_id = $1
     ), deadlines AS (
       SELECT work_id,
         jsonb_strip_nulls(jsonb_build_object(
           'activeLicense', active_license_deadline,
           'evidencePackage', evidence_package_deadline,
           'licenseDocument', license_document_deadline
         )) AS retention_deadlines,
         GREATEST(
           coalesce(active_license_deadline, '-infinity'::timestamptz),
           coalesce(evidence_package_deadline, '-infinity'::timestamptz),
           coalesce(license_document_deadline, '-infinity'::timestamptz)
         ) AS retained_until
       FROM anchors
       WHERE active_license_deadline IS NOT NULL
          OR evidence_package_deadline IS NOT NULL
          OR license_document_deadline IS NOT NULL
     )
     INSERT INTO workspace_retention_expirations (
       workspace_id, request_id, work_id, status, policy_version,
       retention_deadlines, retained_until, attempts, created_at, updated_at
     )
     SELECT $1, $2, work_id, 'pending', $3,
       retention_deadlines, retained_until, 0, $4, $4
     FROM deadlines
     ON CONFLICT (workspace_id, request_id, work_id) DO NOTHING`,
    [
      workspaceId,
      requestId,
      policy.version.trim(),
      input.now,
      policy.evidencePackageRetentionDays,
      policy.licenseDocumentRetentionDays,
      policy.activeLicenseRetentionDays,
    ],
  );
  await client.query(
    `INSERT INTO workspace_retention_expiration_objects (
       workspace_id, request_id, work_id, store_kind, object_key,
       status, attempts, updated_at
     )
     SELECT $1, $2, object.work_id, object.store_kind, object.object_key,
       'pending', 0, $3
     FROM (
       SELECT work_id, 'vault_source'::text AS store_kind, object_key
       FROM vault_files WHERE workspace_id = $1
       UNION ALL
       SELECT work_id, 'vault_public'::text, derivative_object_key
       FROM vault_files
       WHERE workspace_id = $1 AND derivative_object_key IS NOT NULL
       UNION ALL
       SELECT rc.work_id, 'case_capture'::text, cc.object_key
       FROM case_captures cc
       INNER JOIN rights_cases rc
         ON rc.workspace_id = cc.workspace_id AND rc.id = cc.case_id
       WHERE cc.workspace_id = $1 AND cc.object_key IS NOT NULL
       UNION ALL
       SELECT rc.work_id, 'case_evidence'::text, cea.upload_object_key
       FROM case_evidence_attachments cea
       INNER JOIN rights_cases rc
         ON rc.workspace_id = cea.workspace_id AND rc.id = cea.case_id
       WHERE cea.workspace_id = $1
       UNION ALL
       SELECT rc.work_id, 'case_evidence'::text, cea.evidence_object_key
       FROM case_evidence_attachments cea
       INNER JOIN rights_cases rc
         ON rc.workspace_id = cea.workspace_id AND rc.id = cea.case_id
       WHERE cea.workspace_id = $1 AND cea.evidence_object_key IS NOT NULL
       UNION ALL
       SELECT rc.work_id, 'case_evidence'::text,
         inbound.original_message_object_key
       FROM case_response_inbound_responses inbound
       INNER JOIN case_response_deliveries delivery
         ON delivery.workspace_id = inbound.workspace_id
        AND delivery.id = inbound.delivery_id
       INNER JOIN rights_cases rc
         ON rc.workspace_id = delivery.workspace_id
        AND rc.id = delivery.case_id
       WHERE inbound.workspace_id = $1
         AND inbound.original_message_object_key IS NOT NULL
       UNION ALL
       SELECT ld.work_id, 'license_signature_artifact'::text, artifact.object_key
       FROM license_signature_envelopes envelope
       INNER JOIN license_documents ld
         ON ld.workspace_id = envelope.workspace_id
        AND ld.id = envelope.license_document_id
       CROSS JOIN LATERAL (
         VALUES
           (envelope.source_document_object_key),
           (envelope.completed_document_object_key),
           (envelope.completion_certificate_object_key)
       ) artifact(object_key)
       WHERE envelope.workspace_id = $1 AND artifact.object_key IS NOT NULL
     ) object
     INNER JOIN workspace_retention_expirations expiration
       ON expiration.workspace_id = $1 AND expiration.request_id = $2
      AND expiration.work_id = object.work_id
     ON CONFLICT (
       workspace_id, request_id, work_id, store_kind, object_key
     ) DO NOTHING`,
    [workspaceId, requestId, input.now],
  );
}

async function requireClaim(
  client: PoolClient,
  claim: ClaimedWorkspaceRetentionExpiration,
): Promise<void> {
  const result = await client.query(
    `SELECT 1 FROM workspace_retention_expirations
     WHERE workspace_id = $1 AND request_id = $2 AND work_id = $3
       AND status = 'executing' AND claimed_by = $4`,
    [claim.workspaceId, claim.requestId, claim.workId, claim.claimOwner],
  );
  if (result.rowCount !== 1) throw lostClaim();
}

async function deleteRetainedWork(
  client: PoolClient,
  workspaceId: string,
  workId: string,
): Promise<void> {
  const values = [workspaceId, workId];
  await client.query(
    `DELETE FROM notifications
     WHERE workspace_id = $1 AND license_id IN (
       SELECT id FROM licenses WHERE workspace_id = $1 AND work_id = $2
     )`,
    values,
  );
  await client.query(
    `DELETE FROM license_documents WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM evidence_packages WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM rights_cases WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM licenses WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM license_templates template
     WHERE template.workspace_id = $1 AND NOT EXISTS (
       SELECT 1 FROM licenses license
       WHERE license.workspace_id = template.workspace_id
         AND license.template_id = template.id
     )`,
    [workspaceId],
  );
  await client.query(
    `DELETE FROM monitoring_provider_calls WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM monitoring_runs WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM vault_files WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  await client.query(
    `DELETE FROM detections WHERE workspace_id = $1 AND work_id = $2`,
    values,
  );
  const deleted = await client.query(
    `DELETE FROM works WHERE workspace_id = $1 AND id = $2`,
    values,
  );
  if (deleted.rowCount !== 1) {
    throw new Error("보존 만료 작품이 없거나 동시에 변경되었습니다.");
  }
}

function lostClaim(): Error {
  return new Error("보존 만료 claim을 잃었거나 이미 완료되었습니다.");
}
