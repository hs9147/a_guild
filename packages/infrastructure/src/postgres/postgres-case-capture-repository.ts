import type {
  CaseCaptureArtifactKind,
  CaseCaptureStatus,
  CaseCaptureType,
} from "@artist-guild/contracts";
import type {
  AllocateCaseCaptureInput,
  CaseCaptureCleanupRunInput,
  CaseCaptureOperationsMetrics,
  CaseCapture,
  CaseCaptureRepository,
  CaseCaptureSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import {
  CaseCapture as CaseCaptureAggregate,
  DomainConflictError,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface CaseCaptureRow extends QueryResultRow {
  approval_consumed_at: Date | string | null;
  approval_expires_at: Date | string | null;
  approval_reason: null | string;
  approved_at: Date | string | null;
  approved_by_subject: null | string;
  browser_renderer: null | string;
  capture_type: CaseCaptureType;
  captured_at: Date | string | null;
  case_id: string;
  completed_at: Date | string | null;
  content_type: null | string;
  error_code: null | string;
  error_message: null | string;
  final_url: null | string;
  http_status: null | number;
  id: string;
  object_key: null | string;
  requested_at: Date | string;
  requested_by_subject: string;
  screenshot_height: null | number;
  screenshot_width: null | number;
  session_secret_reference: null | string;
  session_secret_reference_hash: null | string;
  sha256: null | string;
  size_bytes: null | string;
  source_url: string;
  status: CaseCaptureStatus;
  updated_at: Date | string;
  version_number: number;
  workspace_id: string;
}

interface CaseCaptureArtifactRow extends QueryResultRow {
  artifact_kind: CaseCaptureArtifactKind;
  capture_id: string;
  captured_at: Date | string;
  content_type: string;
  object_key: string;
  sha256: string;
  size_bytes: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  case_id,
  capture_type,
  source_url,
  version_number,
  status,
  requested_by_subject,
  requested_at,
  approved_at,
  approved_by_subject,
  approval_reason,
  approval_expires_at,
  approval_consumed_at,
  session_secret_reference,
  session_secret_reference_hash,
  browser_renderer,
  screenshot_height,
  screenshot_width,
  final_url,
  http_status,
  content_type,
  size_bytes,
  sha256,
  object_key,
  captured_at,
  completed_at,
  error_code,
  error_message,
  updated_at
`;

export class PostgresCaseCaptureRepository
  implements CaseCaptureRepository
{
  constructor(private readonly pool: Pool) {}

  async createRequested(
    input: AllocateCaseCaptureInput,
    events: readonly OutboxEvent[] = [],
  ): Promise<CaseCaptureSnapshot> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [
            JSON.stringify([
              input.workspaceId,
              input.caseId,
              input.sourceUrl,
            ]),
          ],
        );
        const version = await client.query<{ next_version: number }>(
          `
            SELECT COALESCE(MAX(version_number), 0)::integer + 1 AS next_version
            FROM case_captures
            WHERE workspace_id = $1 AND case_id = $2 AND source_url = $3
          `,
          [input.workspaceId, input.caseId, input.sourceUrl],
        );
        const capture = CaseCaptureAggregate.request({
          ...input,
          versionNumber: version.rows[0]?.next_version ?? 1,
        });
        const snapshot = capture.snapshot();
        await client.query(
          `
            INSERT INTO case_captures (
              id,
              workspace_id,
              case_id,
              capture_type,
              source_url,
              version_number,
              status,
              requested_by_subject,
              requested_at,
              approved_at,
              approved_by_subject,
              approval_reason,
              approval_expires_at,
              approval_consumed_at,
              session_secret_reference,
              session_secret_reference_hash,
              updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NULL, $14, $15, $16)
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.caseId,
            snapshot.captureType,
            snapshot.sourceUrl,
            snapshot.versionNumber,
            snapshot.status,
            snapshot.requestedBySubject,
            snapshot.requestedAt,
            snapshot.approvedAt ?? null,
            snapshot.approvedBySubject ?? null,
            snapshot.approvalReason ?? null,
            snapshot.approvalExpiresAt ?? null,
            snapshot.sessionSecretReference ?? null,
            snapshot.sessionSecretReferenceHash ?? null,
            snapshot.updatedAt,
          ],
        );
        await insertOutboxEvents(client, events);
        return snapshot;
      },
    );
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseCaptureSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<CaseCaptureRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM case_captures
            WHERE workspace_id = $1 AND case_id = $2
            ORDER BY
              requested_at DESC,
              source_url ASC,
              version_number DESC,
              id DESC
          `,
          [workspaceId, caseId],
        );
        const artifacts = await findArtifactsByCaptureIds(
          client,
          workspaceId,
          result.rows.map((row) => row.id),
        );
        return result.rows.map((row) =>
          mapCaseCapture(row, artifacts.get(row.id) ?? []),
        );
      },
    );
  }

  async findById(
    workspaceId: string,
    captureId: string,
  ): Promise<CaseCaptureSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<CaseCaptureRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM case_captures
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, captureId],
        );
        if (!result.rows[0]) return null;
        const artifacts = await findArtifactsByCaptureIds(
          client,
          workspaceId,
          [captureId],
        );
        return mapCaseCapture(
          result.rows[0],
          artifacts.get(captureId) ?? [],
        );
      },
    );
  }

  async isObjectReferenced(
    workspaceId: string,
    objectKey: string,
  ): Promise<boolean> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query(
        `
          SELECT 1
          FROM case_captures
          WHERE workspace_id = $1 AND object_key = $2
          UNION ALL
          SELECT 1
          FROM case_capture_artifacts
          WHERE workspace_id = $1 AND object_key = $2
          LIMIT 1
        `,
        [workspaceId, objectKey],
      );
      return result.rowCount === 1;
    });
  }

  async latestCleanupCursor(): Promise<string | undefined> {
    const latest = await this.latestCleanupRun();
    return latest?.status === "completed"
      ? latest.nextCursor
      : latest?.scanCursor;
  }

  async latestCleanupRun(): Promise<CaseCaptureCleanupRunInput | null> {
    const result = await this.pool.query<{
      completed_at: Date | string;
      cutoff_at: Date | string;
      deleted_count: string;
      error_code: string | null;
      error_message: string | null;
      id: string;
      next_cursor: string | null;
      referenced_count: string;
      scan_cursor: string | null;
      scanned_count: string;
      skipped_count: string;
      started_at: Date | string;
      status: "completed" | "failed";
    }>(`
      SELECT id, cutoff_at, started_at, completed_at, status,
        scan_cursor, next_cursor, scanned_count, referenced_count,
        deleted_count, skipped_count, error_code, error_message
      FROM case_capture_cleanup_runs
      ORDER BY completed_at DESC, id DESC
      LIMIT 1
    `);
    const row = result.rows[0];
    return row ? {
      completedAt: toIsoString(row.completed_at),
      cutoffAt: toIsoString(row.cutoff_at),
      deletedCount: Number(row.deleted_count),
      ...(row.error_code ? { errorCode: row.error_code } : {}),
      ...(row.error_message ? { errorMessage: row.error_message } : {}),
      id: row.id,
      ...(row.next_cursor ? { nextCursor: row.next_cursor } : {}),
      referencedCount: Number(row.referenced_count),
      ...(row.scan_cursor ? { scanCursor: row.scan_cursor } : {}),
      scannedCount: Number(row.scanned_count),
      skippedCount: Number(row.skipped_count),
      startedAt: toIsoString(row.started_at),
      status: row.status,
    } : null;
  }

  async metrics(
    workspaceId: string,
    since: string,
  ): Promise<CaseCaptureOperationsMetrics> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<{
        captured_recent: string;
        failed_recent: string;
        oldest_requested_at: Date | string | null;
        requested: string;
      }>(`
        SELECT
          count(*) FILTER (WHERE status = 'requested')::text AS requested,
          min(requested_at) FILTER (WHERE status = 'requested') AS oldest_requested_at,
          count(*) FILTER (
            WHERE status = 'captured' AND completed_at >= $2
          )::text AS captured_recent,
          count(*) FILTER (
            WHERE status = 'failed' AND completed_at >= $2
          )::text AS failed_recent
        FROM case_captures
        WHERE workspace_id = $1
      `, [workspaceId, since]);
      const row = result.rows[0]!;
      return {
        capturedRecent: Number(row.captured_recent),
        failedRecent: Number(row.failed_recent),
        ...(row.oldest_requested_at
          ? { oldestRequestedAt: toIsoString(row.oldest_requested_at) }
          : {}),
        requested: Number(row.requested),
      };
    });
  }

  async recordCleanupRun(input: CaseCaptureCleanupRunInput): Promise<void> {
    await this.pool.query(`
      INSERT INTO case_capture_cleanup_runs (
        id, cutoff_at, started_at, completed_at, status,
        scan_cursor, next_cursor, scanned_count, referenced_count,
        deleted_count, skipped_count, error_code, error_message
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    `, [
      input.id,
      input.cutoffAt,
      input.startedAt,
      input.completedAt,
      input.status,
      input.scanCursor ?? null,
      input.nextCursor ?? null,
      input.scannedCount,
      input.referencedCount,
      input.deletedCount,
      input.skippedCount,
      input.errorCode ?? null,
      input.errorMessage ?? null,
    ]);
  }

  async save(
    capture: CaseCapture,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = capture.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        const result = await client.query(
          `
            UPDATE case_captures
            SET
              status = $3,
              final_url = $4,
              http_status = $5,
              content_type = $6,
              size_bytes = $7,
              sha256 = $8,
              object_key = $9,
              captured_at = $10,
              completed_at = $11,
              error_code = $12,
              error_message = $13,
              browser_renderer = $14,
              screenshot_height = $15,
              screenshot_width = $16,
              updated_at = $17,
              approval_consumed_at = $18,
              session_secret_reference = $19
            WHERE workspace_id = $1 AND id = $2 AND status = 'requested'
            RETURNING id
          `,
          [
            snapshot.workspaceId,
            snapshot.id,
            snapshot.status,
            snapshot.finalUrl ?? null,
            snapshot.httpStatus ?? null,
            snapshot.contentType ?? null,
            snapshot.sizeBytes ?? null,
            snapshot.sha256 ?? null,
            snapshot.objectKey ?? null,
            snapshot.capturedAt ?? null,
            snapshot.completedAt ?? null,
            snapshot.errorCode ?? null,
            snapshot.errorMessage ?? null,
            snapshot.browserRenderer ?? null,
            snapshot.screenshotHeight ?? null,
            snapshot.screenshotWidth ?? null,
            snapshot.updatedAt,
            snapshot.approvalConsumedAt ?? null,
            snapshot.sessionSecretReference ?? null,
          ],
        );

        if (result.rowCount !== 1) {
          throw new DomainConflictError(
            "캡처 기록이 이미 완료되었거나 저장 상태가 일치하지 않습니다.",
          );
        }


        for (const artifact of snapshot.artifacts ?? []) {
          await client.query(
            `
              INSERT INTO case_capture_artifacts (
                workspace_id,
                capture_id,
                artifact_kind,
                content_type,
                size_bytes,
                sha256,
                object_key,
                captured_at
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            `,
            [
              snapshot.workspaceId,
              snapshot.id,
              artifact.kind,
              artifact.contentType,
              artifact.sizeBytes,
              artifact.sha256,
              artifact.objectKey,
              artifact.capturedAt,
            ],
          );
        }

        await insertOutboxEvents(client, events);
      },
    );
  }

  async recordEvents(
    workspaceId: string,
    events: readonly OutboxEvent[],
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      await insertOutboxEvents(client, events);
    });
  }
}

function mapCaseCapture(
  row: CaseCaptureRow,
  artifacts: CaseCaptureArtifactRow[],
): CaseCaptureSnapshot {
  return {
    captureType: row.capture_type,
    caseId: row.case_id,
    id: row.id,
    requestedAt: toIsoString(row.requested_at),
    requestedBySubject: row.requested_by_subject,
    sourceUrl: row.source_url,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    versionNumber: row.version_number,
    workspaceId: row.workspace_id,
    ...(artifacts.length > 0
      ? {
          artifacts: artifacts.map((artifact) => ({
            capturedAt: toIsoString(artifact.captured_at),
            contentType: artifact.content_type,
            kind: artifact.artifact_kind,
            objectKey: artifact.object_key,
            sha256: artifact.sha256,
            sizeBytes: Number(artifact.size_bytes),
          })),
        }
      : {}),
    ...(row.approval_consumed_at
      ? { approvalConsumedAt: toIsoString(row.approval_consumed_at) }
      : {}),
    ...(row.approval_expires_at
      ? { approvalExpiresAt: toIsoString(row.approval_expires_at) }
      : {}),
    ...(row.approval_reason ? { approvalReason: row.approval_reason } : {}),
    ...(row.approved_at ? { approvedAt: toIsoString(row.approved_at) } : {}),
    ...(row.approved_by_subject
      ? { approvedBySubject: row.approved_by_subject }
      : {}),
    ...(row.captured_at
      ? { capturedAt: toIsoString(row.captured_at) }
      : {}),
    ...(row.browser_renderer
      ? { browserRenderer: row.browser_renderer }
      : {}),
    ...(row.completed_at
      ? { completedAt: toIsoString(row.completed_at) }
      : {}),
    ...(row.content_type ? { contentType: row.content_type } : {}),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
    ...(row.error_message ? { errorMessage: row.error_message } : {}),
    ...(row.final_url ? { finalUrl: row.final_url } : {}),
    ...(row.http_status !== null ? { httpStatus: row.http_status } : {}),
    ...(row.object_key ? { objectKey: row.object_key } : {}),
    ...(row.sha256 ? { sha256: row.sha256 } : {}),
    ...(row.screenshot_height !== null
      ? { screenshotHeight: row.screenshot_height }
      : {}),
    ...(row.screenshot_width !== null
      ? { screenshotWidth: row.screenshot_width }
      : {}),
    ...(row.session_secret_reference
      ? { sessionSecretReference: row.session_secret_reference }
      : {}),
    ...(row.session_secret_reference_hash
      ? { sessionSecretReferenceHash: row.session_secret_reference_hash }
      : {}),
    ...(row.size_bytes !== null ? { sizeBytes: Number(row.size_bytes) } : {}),
  };
}

async function findArtifactsByCaptureIds(
  client: PoolClient,
  workspaceId: string,
  captureIds: string[],
): Promise<Map<string, CaseCaptureArtifactRow[]>> {
  if (captureIds.length === 0) return new Map();
  const result = await client.query<CaseCaptureArtifactRow>(
    `
      SELECT
        capture_id,
        artifact_kind,
        content_type,
        size_bytes,
        sha256,
        object_key,
        captured_at
      FROM case_capture_artifacts
      WHERE workspace_id = $1 AND capture_id = ANY($2::text[])
      ORDER BY capture_id ASC, artifact_kind ASC
    `,
    [workspaceId, captureIds],
  );
  const grouped = new Map<string, CaseCaptureArtifactRow[]>();
  for (const row of result.rows) {
    const items = grouped.get(row.capture_id) ?? [];
    items.push(row);
    grouped.set(row.capture_id, items);
  }
  return grouped;
}
