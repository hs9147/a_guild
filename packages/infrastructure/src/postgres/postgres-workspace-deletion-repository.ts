import type {
  WorkspaceDeletionBackupProofResponse,
  WorkspaceRetentionExpirationSummaryResponse,
  WorkspaceDeletionInventorySummary,
  WorkspaceDeletionRetentionException,
  WorkspaceDeletionRetentionReason,
} from "@artist-guild/contracts";
import type {
  ClaimDueWorkspaceDeletionsInput,
  ClaimDueWorkspaceDeletionBackupProofsInput,
  ClaimedWorkspaceDeletionBackupProof,
  ClaimedWorkspaceDeletion,
  OutboxEvent,
  WorkspaceDeletionObject,
  WorkspaceDeletionObjectStoreKind,
  WorkspaceDeletionPlan,
  WorkspaceDeletionRepository,
  WorkspaceDeletionBackupProofRepository,
  RecordWorkspaceDeletionBackupCheckInput,
  WorkspaceDeletionRequest,
  WorkspaceDeletionSnapshot,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface DeletionRequestRow extends QueryResultRow {
  attempts: number;
  cancelled_at: Date | string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  id: string;
  inventory: WorkspaceDeletionInventorySummary;
  last_error: string | null;
  policy_version: string;
  requested_by_subject_hash: string;
  retention_exceptions: WorkspaceDeletionRetentionException[];
  scheduled_for: Date | string;
  started_at: Date | string | null;
  status: WorkspaceDeletionSnapshot["status"];
  updated_at: Date | string;
  workspace_id: string;
  backup_deletion_proof: WorkspaceDeletionBackupProofResponse | null;
  retention_expiration: WorkspaceRetentionExpirationSummaryResponse | null;
}

interface WorkspaceRow extends QueryResultRow {
  id: string;
}

interface ClaimedDeletionRow extends QueryResultRow {
  id: string;
  workspace_id: string;
}

interface HeldWorkRow extends QueryResultRow {
  has_active_license: boolean;
  has_evidence_package: boolean;
  has_license_document: boolean;
  work_id: string;
}

interface ObjectRow extends QueryResultRow {
  force_delete: boolean;
  object_key: string;
  store_kind: WorkspaceDeletionObjectStoreKind;
  work_id: string;
}

interface MonitoringBillingSourceRow extends QueryResultRow {
  object_key: string;
}

interface DeletionObjectRow extends QueryResultRow {
  action: WorkspaceDeletionObject["action"];
  attempts: number;
  last_error: string | null;
  object_key: string;
  retention_reason: WorkspaceDeletionRetentionReason | null;
  status: WorkspaceDeletionObject["status"];
  store_kind: WorkspaceDeletionObjectStoreKind;
  updated_at: Date | string;
}

const REQUEST_COLUMNS = `
  id, workspace_id, status, policy_version, requested_by_subject_hash,
  inventory, retention_exceptions, scheduled_for, attempts, started_at,
  completed_at, cancelled_at, last_error, created_at, updated_at,
  (
    SELECT jsonb_strip_nulls(jsonb_build_object(
      'attempts', proof.attempts,
      'boundaryAt', proof.boundary_at,
      'blockingRecoveryPointCount', proof.blocking_recovery_point_count,
      'checkedAt', proof.last_checked_at,
      'evidenceSha256', proof.evidence_sha256,
      'lastError', proof.last_error,
      'status', proof.status,
      'verifiedAt', proof.verified_at
    ))
    FROM workspace_deletion_backup_proofs proof
    WHERE proof.workspace_id = workspace_deletion_requests.workspace_id
      AND proof.request_id = workspace_deletion_requests.id
  ) AS backup_deletion_proof
  ,(
    SELECT jsonb_strip_nulls(jsonb_build_object(
      'completedWorks', count(*) FILTER (WHERE expiration.status = 'completed'),
      'executingWorks', count(*) FILTER (WHERE expiration.status = 'executing'),
      'failedWorks', count(*) FILTER (WHERE expiration.status = 'failed'),
      'nextRetainedUntil', min(expiration.retained_until)
        FILTER (WHERE expiration.status <> 'completed'),
      'pendingWorks', count(*) FILTER (WHERE expiration.status = 'pending'),
      'totalWorks', count(*)
    ))
    FROM workspace_retention_expirations expiration
    WHERE expiration.workspace_id = workspace_deletion_requests.workspace_id
      AND expiration.request_id = workspace_deletion_requests.id
    HAVING count(*) > 0
  ) AS retention_expiration
`;

export class PostgresWorkspaceDeletionRepository
  implements
    WorkspaceDeletionRepository,
    WorkspaceDeletionBackupProofRepository
{
  constructor(private readonly pool: Pool) {}

  async claimDue(
    input: ClaimDueWorkspaceDeletionsInput,
  ): Promise<ClaimedWorkspaceDeletion[]> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1) {
      throw new Error("삭제 claim limit이 올바르지 않습니다.");
    }
    const workspaces = await this.pool.query<WorkspaceRow>(
      `SELECT id FROM workspaces
       WHERE status = 'pending_deletion'
       ORDER BY id`,
    );
    const claimed: ClaimedWorkspaceDeletion[] = [];
    for (const workspace of workspaces.rows) {
      const remaining = input.limit - claimed.length;
      if (remaining <= 0) break;
      const result = await withWorkspaceTransaction(
        this.pool,
        workspace.id,
        (client) =>
          client.query<ClaimedDeletionRow>(
            `WITH candidates AS (
               SELECT id
               FROM workspace_deletion_requests
               WHERE workspace_id = $1
                 AND scheduled_for <= $2
                 AND (
                   (
                     status = 'scheduled' AND
                     (claimed_until IS NULL OR claimed_until <= $2)
                   ) OR (
                     status = 'failed' AND updated_at <= $3 AND
                     (claimed_until IS NULL OR claimed_until <= $2)
                   ) OR (
                     status = 'executing' AND claimed_until <= $2
                   )
                 )
               ORDER BY scheduled_for, updated_at, id
               FOR UPDATE SKIP LOCKED
               LIMIT $4
             )
             UPDATE workspace_deletion_requests AS request SET
               claimed_by = $5,
               claimed_until = $6
             FROM candidates
             WHERE request.workspace_id = $1
               AND request.id = candidates.id
             RETURNING request.id, request.workspace_id`,
            [
              workspace.id,
              input.now,
              input.failedBefore,
              remaining,
              input.workerId,
              input.claimedUntil,
            ],
          ),
      );
      claimed.push(
        ...result.rows.map((row) => ({
          requestId: row.id,
          workspaceId: row.workspace_id,
        })),
      );
    }
    return claimed;
  }

  async claimDueBackupProofs(
    input: ClaimDueWorkspaceDeletionBackupProofsInput,
  ): Promise<ClaimedWorkspaceDeletionBackupProof[]> {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1) {
      throw new Error("백업 증명 claim limit이 올바르지 않습니다.");
    }
    const workspaces = await this.pool.query<WorkspaceRow>(
      `SELECT id FROM workspaces WHERE status = 'deleted' ORDER BY id`,
    );
    const claimed: ClaimedWorkspaceDeletionBackupProof[] = [];
    for (const workspace of workspaces.rows) {
      const remaining = input.limit - claimed.length;
      if (remaining <= 0) break;
      const result = await withWorkspaceTransaction(
        this.pool,
        workspace.id,
        (client) => client.query<{
          boundary_at: Date | string;
          request_id: string;
          workspace_id: string;
        } & QueryResultRow>(
          `WITH candidates AS (
             SELECT workspace_id, request_id
             FROM workspace_deletion_backup_proofs
             WHERE workspace_id = $1
               AND status IN ('pending', 'failed')
               AND (last_checked_at IS NULL OR last_checked_at <= $2)
               AND (claimed_until IS NULL OR claimed_until <= $3)
             ORDER BY last_checked_at ASC NULLS FIRST, boundary_at, request_id
             FOR UPDATE SKIP LOCKED
             LIMIT $4
           )
           UPDATE workspace_deletion_backup_proofs proof SET
             claimed_by = $5,
             claimed_until = $6
           FROM candidates
           WHERE proof.workspace_id = candidates.workspace_id
             AND proof.request_id = candidates.request_id
           RETURNING proof.workspace_id, proof.request_id, proof.boundary_at`,
          [
            workspace.id,
            input.retryBefore,
            input.now,
            remaining,
            input.workerId,
            input.claimedUntil,
          ],
        ),
      );
      claimed.push(...result.rows.map((row) => ({
        boundaryAt: toIsoString(row.boundary_at),
        claimOwner: input.workerId,
        requestId: row.request_id,
        workspaceId: row.workspace_id,
      })));
    }
    return claimed;
  }

  async recordBackupCheck(
    input: RecordWorkspaceDeletionBackupCheckInput,
    event?: OutboxEvent,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const locked = await client.query<{ attempts: number } & QueryResultRow>(
        `SELECT attempts
         FROM workspace_deletion_backup_proofs
         WHERE workspace_id = $1 AND request_id = $2
           AND status IN ('pending', 'failed') AND claimed_by = $3
         FOR UPDATE`,
        [input.workspaceId, input.requestId, input.claimOwner],
      );
      const current = locked.rows[0];
      if (!current) {
        throw new Error("백업 증명 claim을 잃었거나 이미 검증되었습니다.");
      }
      const attempt = current.attempts + 1;
      await client.query(
        `INSERT INTO workspace_deletion_backup_checks (
           workspace_id, request_id, attempt, provider_id, status, checked_at,
           blocking_recovery_point_count,
           latest_blocking_recovery_point_created_at,
           evidence, evidence_sha256, error
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)`,
        [
          input.workspaceId,
          input.requestId,
          attempt,
          input.providerId,
          input.status,
          input.checkedAt,
          input.blockingRecoveryPointCount,
          input.latestBlockingRecoveryPointCreatedAt ?? null,
          input.evidence ? JSON.stringify(input.evidence) : null,
          input.evidenceSha256 ?? null,
          input.lastError ?? null,
        ],
      );
      const updated = await client.query(
        `UPDATE workspace_deletion_backup_proofs SET
           status = $4, provider_id = $5, attempts = $6,
           blocking_recovery_point_count = $7,
           latest_blocking_recovery_point_created_at = $8,
           evidence_sha256 = $9, last_checked_at = $10,
           verified_at = CASE WHEN $4 = 'verified' THEN $10::timestamptz ELSE NULL END,
           last_error = $11, claimed_by = NULL, claimed_until = NULL
         WHERE workspace_id = $1 AND request_id = $2 AND claimed_by = $3`,
        [
          input.workspaceId,
          input.requestId,
          input.claimOwner,
          input.status,
          input.providerId,
          attempt,
          input.blockingRecoveryPointCount,
          input.latestBlockingRecoveryPointCreatedAt ?? null,
          input.evidenceSha256 ?? null,
          input.checkedAt,
          input.lastError ?? null,
        ],
      );
      if (updated.rowCount !== 1) {
        throw new Error("백업 증명 상태가 동시에 변경되었습니다.");
      }
      if (event) await insertOutboxEvents(client, [event]);
    });
  }

  async inventory(workspaceId: string, at: string): Promise<WorkspaceDeletionPlan> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const heldResult = await client.query<HeldWorkRow>(
        `
          SELECT
            w.id AS work_id,
            EXISTS (
              SELECT 1 FROM evidence_packages ep
              WHERE ep.workspace_id = w.workspace_id AND ep.work_id = w.id
            ) AS has_evidence_package,
            EXISTS (
              SELECT 1 FROM license_documents ld
              WHERE ld.workspace_id = w.workspace_id AND ld.work_id = w.id
            ) AS has_license_document,
            EXISTS (
              SELECT 1 FROM licenses l
              WHERE l.workspace_id = w.workspace_id AND l.work_id = w.id
                AND l.status IN ('issued', 'accepted')
            ) AS has_active_license
          FROM works w
          WHERE w.workspace_id = $1
          ORDER BY w.id ASC
        `,
        [workspaceId],
      );
      const reasons = new Map<string, WorkspaceDeletionRetentionReason>();
      for (const row of heldResult.rows) {
        const reason = retentionReason(row);
        if (reason) reasons.set(row.work_id, reason);
      }
      const objectsResult = await client.query<ObjectRow>(
        `
          SELECT work_id, 'vault_source'::text AS store_kind,
            object_key, false AS force_delete
          FROM vault_files
          WHERE workspace_id = $1
          UNION ALL
          SELECT work_id, 'vault_public'::text AS store_kind,
            derivative_object_key AS object_key, false AS force_delete
          FROM vault_files
          WHERE workspace_id = $1 AND derivative_object_key IS NOT NULL
          UNION ALL
          SELECT rc.work_id, 'case_capture'::text AS store_kind,
            artifact.object_key, false AS force_delete
          FROM case_capture_artifacts artifact
          INNER JOIN case_captures cc
            ON cc.workspace_id = artifact.workspace_id
           AND cc.id = artifact.capture_id
          INNER JOIN rights_cases rc
            ON rc.workspace_id = cc.workspace_id AND rc.id = cc.case_id
          WHERE artifact.workspace_id = $1
          UNION ALL
          SELECT rc.work_id, 'case_evidence'::text AS store_kind,
            cea.upload_object_key AS object_key, true AS force_delete
          FROM case_evidence_attachments cea
          INNER JOIN rights_cases rc
            ON rc.workspace_id = cea.workspace_id AND rc.id = cea.case_id
          WHERE cea.workspace_id = $1
          UNION ALL
          SELECT rc.work_id, 'case_evidence'::text AS store_kind,
            cea.evidence_object_key AS object_key, false AS force_delete
          FROM case_evidence_attachments cea
          INNER JOIN rights_cases rc
            ON rc.workspace_id = cea.workspace_id AND rc.id = cea.case_id
          WHERE cea.workspace_id = $1 AND cea.evidence_object_key IS NOT NULL
          UNION ALL
          SELECT rc.work_id, 'case_evidence'::text AS store_kind,
            inbound.original_message_object_key AS object_key,
            false AS force_delete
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
          SELECT ld.work_id, 'license_signature_artifact'::text AS store_kind,
            artifact.object_key, false AS force_delete
          FROM license_signature_envelopes envelope
          INNER JOIN license_documents ld
            ON ld.workspace_id = envelope.workspace_id
           AND ld.id = envelope.license_document_id
          CROSS JOIN LATERAL (
            VALUES
              (envelope.source_document_object_key),
              (envelope.completed_document_object_key),
              (envelope.completion_certificate_object_key)
          ) AS artifact(object_key)
          WHERE envelope.workspace_id = $1 AND artifact.object_key IS NOT NULL
        `,
        [workspaceId],
      );
      const monitoringBillingSources =
        await client.query<MonitoringBillingSourceRow>(
          `
            SELECT object_key
            FROM monitoring_provider_billing_sources
            WHERE workspace_id = $1
            ORDER BY object_key ASC
          `,
          [workspaceId],
        );
      const deduplicated = new Map<string, WorkspaceDeletionObject>();
      for (const row of objectsResult.rows) {
        const reason = row.force_delete ? undefined : reasons.get(row.work_id);
        const object: WorkspaceDeletionObject = {
          action: reason ? "retain" : "delete",
          attempts: 0,
          objectKey: row.object_key,
          status: reason ? "retained" : "pending",
          storeKind: row.store_kind,
          updatedAt: at,
          ...(reason ? { retentionReason: reason } : {}),
        };
        const key = `${object.storeKind}\u0000${object.objectKey}`;
        const existing = deduplicated.get(key);
        if (!existing || (existing.action === "delete" && object.action === "retain")) {
          deduplicated.set(key, object);
        }
      }
      for (const row of monitoringBillingSources.rows) {
        const object: WorkspaceDeletionObject = {
          action: "delete",
          attempts: 0,
          objectKey: row.object_key,
          status: "pending",
          storeKind: "monitoring_billing_source",
          updatedAt: at,
        };
        deduplicated.set(
          `${object.storeKind}\u0000${object.objectKey}`,
          object,
        );
      }
      const objects = [...deduplicated.values()].sort(
        (a, b) => a.storeKind.localeCompare(b.storeKind) || a.objectKey.localeCompare(b.objectKey),
      );
      const totalWorks = heldResult.rows.length;
      const retainedWorks = reasons.size;
      const retainedObjects = objects.filter((object) => object.action === "retain").length;
      const inventory: WorkspaceDeletionInventorySummary = {
        deletableObjects: objects.length - retainedObjects,
        deletableWorks: totalWorks - retainedWorks,
        retainedObjects,
        retainedWorks,
        totalObjects: objects.length,
        totalWorks,
      };
      return {
        heldWorkIds: [...reasons.keys()].sort(),
        inventory,
        objects,
        retentionExceptions: retentionExceptions(reasons, objects),
      };
    });
  }

  async create(
    request: WorkspaceDeletionRequest,
    objects: WorkspaceDeletionObject[],
    event: OutboxEvent,
  ): Promise<void> {
    const snapshot = request.snapshot();
    await withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      await insertRequest(client, snapshot);
      for (const object of objects) {
        await client.query(
          `
            INSERT INTO workspace_deletion_objects (
              workspace_id, request_id, store_kind, object_key, action,
              retention_reason, status, attempts, last_error, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          `,
          [
            snapshot.workspaceId,
            snapshot.id,
            object.storeKind,
            object.objectKey,
            object.action,
            object.retentionReason ?? null,
            object.status,
            object.attempts,
            object.lastError ?? null,
            object.updatedAt,
          ],
        );
      }
      const updated = await client.query(
        `
          UPDATE workspaces
          SET status = 'pending_deletion', deletion_request_id = $2,
            deleted_at = NULL, updated_at = $3
          WHERE id = $1 AND status = 'active'
        `,
        [snapshot.workspaceId, snapshot.id, snapshot.createdAt],
      );
      if ((updated.rowCount ?? 0) !== 1) {
        throw new Error("활성 작업공간만 삭제 예약할 수 있습니다.");
      }
      await insertOutboxEvents(client, [event]);
    });
  }

  async save(
    request: WorkspaceDeletionRequest,
    event: OutboxEvent,
    expectedUpdatedAt: string,
  ): Promise<void> {
    const snapshot = request.snapshot();
    await withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      await updateRequest(client, snapshot, expectedUpdatedAt);
      if (snapshot.status === "cancelled") {
        await client.query(
          `
            UPDATE workspaces
            SET status = 'active', deletion_request_id = NULL,
              deleted_at = NULL, updated_at = $3
            WHERE id = $1 AND deletion_request_id = $2
          `,
          [snapshot.workspaceId, snapshot.id, snapshot.updatedAt],
        );
      }
      await insertOutboxEvents(client, [event]);
    });
  }

  async complete(
    request: WorkspaceDeletionRequest,
    heldWorkIds: string[],
    event: OutboxEvent,
    expectedUpdatedAt: string,
  ): Promise<void> {
    const snapshot = request.snapshot();
    await withWorkspaceTransaction(this.pool, snapshot.workspaceId, async (client) => {
      const values: [string, string[]] = [snapshot.workspaceId, heldWorkIds];
      await client.query(
        `DELETE FROM notifications WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM notification_preferences WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM rights_cases WHERE workspace_id = $1 AND NOT (work_id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM licenses WHERE workspace_id = $1 AND NOT (work_id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM license_templates template
         WHERE template.workspace_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM licenses license
             WHERE license.workspace_id = template.workspace_id
               AND license.template_id = template.id
           )`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM monitoring_provider_billing_fetch_runs WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM monitoring_provider_billing_fetch_configurations WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM monitoring_provider_billing_imports WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM monitoring_provider_calls WHERE workspace_id = $1 AND NOT (work_id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM monitoring_runs WHERE workspace_id = $1 AND NOT (work_id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM monitoring_allowlist_entries WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `DELETE FROM vault_files WHERE workspace_id = $1 AND NOT (work_id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM detections WHERE workspace_id = $1 AND NOT (work_id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM works WHERE workspace_id = $1 AND NOT (id = ANY($2::text[]))`,
        values,
      );
      await client.query(
        `DELETE FROM workspace_memberships WHERE workspace_id = $1`,
        [snapshot.workspaceId],
      );
      await client.query(
        `
          UPDATE workspaces
          SET name = 'Deleted workspace', created_by_subject = 'deleted',
            status = 'deleted', deletion_request_id = $2,
            deleted_at = $3, updated_at = $3
          WHERE id = $1 AND deletion_request_id = $2
        `,
        [snapshot.workspaceId, snapshot.id, snapshot.completedAt],
      );
      await updateRequest(client, snapshot, expectedUpdatedAt);
      const backupProof = snapshot.backupDeletionProof;
      if (!backupProof) {
        throw new Error("완료된 삭제 요청의 백업 증명 경계가 없습니다.");
      }
      await client.query(
        `INSERT INTO workspace_deletion_backup_proofs (
           workspace_id, request_id, boundary_at
         ) VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, request_id) DO NOTHING`,
        [snapshot.workspaceId, snapshot.id, backupProof.boundaryAt],
      );
      await insertOutboxEvents(client, [event]);
    });
  }

  async findActiveByWorkspace(workspaceId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeletionRequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM workspace_deletion_requests
         WHERE workspace_id = $1 AND status IN ('scheduled', 'executing', 'failed')`,
        [workspaceId],
      );
      return result.rows[0] ? mapRequest(result.rows[0]) : null;
    });
  }

  async findById(workspaceId: string, requestId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeletionRequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM workspace_deletion_requests
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, requestId],
      );
      return result.rows[0] ? mapRequest(result.rows[0]) : null;
    });
  }

  async listByWorkspace(workspaceId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeletionRequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM workspace_deletion_requests
         WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC`,
        [workspaceId],
      );
      return result.rows.map(mapRequest);
    });
  }

  async listObjects(workspaceId: string, requestId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeletionObjectRow>(
        `
          SELECT store_kind, object_key, action, retention_reason,
            status, attempts, last_error, updated_at
          FROM workspace_deletion_objects
          WHERE workspace_id = $1 AND request_id = $2
          ORDER BY store_kind ASC, object_key ASC
        `,
        [workspaceId, requestId],
      );
      return result.rows.map(mapObject);
    });
  }

  markObjectDeleted(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    at: string,
  ) {
    return this.updateObject(workspaceId, requestId, storeKind, objectKey, "deleted", null, at);
  }

  markObjectFailed(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    error: string,
    at: string,
  ) {
    return this.updateObject(workspaceId, requestId, storeKind, objectKey, "failed", error, at);
  }

  private async updateObject(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    status: "deleted" | "failed",
    error: string | null,
    at: string,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      await client.query(
        `
          UPDATE workspace_deletion_objects
          SET status = $5, attempts = attempts + 1, last_error = $6, updated_at = $7
          WHERE workspace_id = $1 AND request_id = $2
            AND store_kind = $3 AND object_key = $4 AND action = 'delete'
        `,
        [workspaceId, requestId, storeKind, objectKey, status, error, at],
      );
    });
  }
}

function retentionReason(row: HeldWorkRow): WorkspaceDeletionRetentionReason | undefined {
  if (row.has_evidence_package) return "evidence_package";
  if (row.has_license_document) return "license_document";
  if (row.has_active_license) return "accepted_or_issued_license";
  return undefined;
}

function retentionExceptions(
  reasons: Map<string, WorkspaceDeletionRetentionReason>,
  objects: WorkspaceDeletionObject[],
): WorkspaceDeletionRetentionException[] {
  const result = new Map<WorkspaceDeletionRetentionReason, WorkspaceDeletionRetentionException>();
  for (const reason of reasons.values()) {
    const item = result.get(reason) ?? { objectCount: 0, reason, workCount: 0 };
    item.workCount += 1;
    result.set(reason, item);
  }
  for (const object of objects) {
    if (!object.retentionReason) continue;
    const item = result.get(object.retentionReason);
    if (item) item.objectCount += 1;
  }
  return [...result.values()].sort((a, b) => a.reason.localeCompare(b.reason));
}

async function insertRequest(client: import("pg").PoolClient, snapshot: WorkspaceDeletionSnapshot) {
  await client.query(
    `
      INSERT INTO workspace_deletion_requests (
        id, workspace_id, status, policy_version, requested_by_subject_hash,
        inventory, retention_exceptions, scheduled_for, attempts, started_at,
        completed_at, cancelled_at, last_error, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10,
        $11, $12, $13, $14, $15
      )
    `,
    requestValues(snapshot),
  );
}

async function updateRequest(
  client: import("pg").PoolClient,
  snapshot: WorkspaceDeletionSnapshot,
  expectedUpdatedAt: string,
) {
  const result = await client.query(
    `
      UPDATE workspace_deletion_requests SET
        status = $3, policy_version = $4, requested_by_subject_hash = $5,
        inventory = $6::jsonb, retention_exceptions = $7::jsonb,
        scheduled_for = $8, attempts = $9, started_at = $10,
        completed_at = $11, cancelled_at = $12, last_error = $13,
        created_at = $14, updated_at = $15,
        claimed_by = CASE WHEN $3 = 'executing' THEN claimed_by ELSE NULL END,
        claimed_until = CASE WHEN $3 = 'executing' THEN claimed_until ELSE NULL END
      WHERE id = $1 AND workspace_id = $2 AND updated_at = $16
    `,
    [...requestValues(snapshot), expectedUpdatedAt],
  );
  if (result.rowCount !== 1) {
    throw new Error("삭제 요청이 동시에 변경되었습니다.");
  }
}

function requestValues(snapshot: WorkspaceDeletionSnapshot) {
  return [
    snapshot.id,
    snapshot.workspaceId,
    snapshot.status,
    snapshot.policyVersion,
    snapshot.requestedBySubjectHash,
    JSON.stringify(snapshot.inventory),
    JSON.stringify(snapshot.retentionExceptions),
    snapshot.scheduledFor,
    snapshot.attempts,
    snapshot.startedAt ?? null,
    snapshot.completedAt ?? null,
    snapshot.cancelledAt ?? null,
    snapshot.lastError ?? null,
    snapshot.createdAt,
    snapshot.updatedAt,
  ];
}

function mapRequest(row: DeletionRequestRow): WorkspaceDeletionSnapshot {
  const snapshot: WorkspaceDeletionSnapshot = {
    attempts: row.attempts,
    createdAt: toIsoString(row.created_at),
    id: row.id,
    inventory: structuredClone(row.inventory),
    policyVersion: row.policy_version,
    requestedBySubjectHash: row.requested_by_subject_hash,
    retentionExceptions: structuredClone(row.retention_exceptions),
    scheduledFor: toIsoString(row.scheduled_for),
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
  };
  optionalDate(snapshot, "startedAt", row.started_at);
  optionalDate(snapshot, "completedAt", row.completed_at);
  optionalDate(snapshot, "cancelledAt", row.cancelled_at);
  if (row.last_error) snapshot.lastError = row.last_error;
  if (row.backup_deletion_proof) {
    snapshot.backupDeletionProof = mapBackupProof(row.backup_deletion_proof);
  }
  if (row.retention_expiration) {
    snapshot.retentionExpiration = mapRetentionExpiration(
      row.retention_expiration,
    );
  }
  return snapshot;
}

function mapRetentionExpiration(
  value: WorkspaceRetentionExpirationSummaryResponse,
): WorkspaceRetentionExpirationSummaryResponse {
  return {
    completedWorks: Number(value.completedWorks),
    executingWorks: Number(value.executingWorks),
    failedWorks: Number(value.failedWorks),
    pendingWorks: Number(value.pendingWorks),
    totalWorks: Number(value.totalWorks),
    ...(value.nextRetainedUntil
      ? { nextRetainedUntil: toIsoString(value.nextRetainedUntil) }
      : {}),
  };
}

function mapBackupProof(
  value: WorkspaceDeletionBackupProofResponse,
): WorkspaceDeletionBackupProofResponse {
  return {
    attempts: value.attempts,
    boundaryAt: toIsoString(value.boundaryAt),
    blockingRecoveryPointCount: value.blockingRecoveryPointCount,
    status: value.status,
    ...(value.checkedAt ? { checkedAt: toIsoString(value.checkedAt) } : {}),
    ...(value.evidenceSha256 ? { evidenceSha256: value.evidenceSha256 } : {}),
    ...(value.lastError ? { lastError: value.lastError } : {}),
    ...(value.verifiedAt ? { verifiedAt: toIsoString(value.verifiedAt) } : {}),
  };
}

function mapObject(row: DeletionObjectRow): WorkspaceDeletionObject {
  return {
    action: row.action,
    attempts: row.attempts,
    objectKey: row.object_key,
    status: row.status,
    storeKind: row.store_kind,
    updatedAt: toIsoString(row.updated_at),
    ...(row.retention_reason ? { retentionReason: row.retention_reason } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
  };
}

function optionalDate(
  snapshot: WorkspaceDeletionSnapshot,
  key: "cancelledAt" | "completedAt" | "startedAt",
  value: Date | string | null,
) {
  if (value) snapshot[key] = toIsoString(value);
}
