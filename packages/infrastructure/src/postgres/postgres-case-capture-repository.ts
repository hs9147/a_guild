import type {
  CaseCaptureStatus,
  CaseCaptureType,
} from "@artist-guild/contracts";
import type {
  AllocateCaseCaptureInput,
  CaseCapture,
  CaseCaptureRepository,
  CaseCaptureSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import {
  CaseCapture as CaseCaptureAggregate,
  DomainConflictError,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface CaseCaptureRow extends QueryResultRow {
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
  sha256: null | string;
  size_bytes: null | string;
  source_url: string;
  status: CaseCaptureStatus;
  updated_at: Date | string;
  version_number: number;
  workspace_id: string;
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
              updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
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
        return result.rows.map(mapCaseCapture);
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
        return result.rows[0] ? mapCaseCapture(result.rows[0]) : null;
      },
    );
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
              updated_at = $17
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
          ],
        );

        if (result.rowCount !== 1) {
          throw new DomainConflictError(
            "캡처 기록이 이미 완료되었거나 저장 상태가 일치하지 않습니다.",
          );
        }

        await insertOutboxEvents(client, events);
      },
    );
  }
}

function mapCaseCapture(row: CaseCaptureRow): CaseCaptureSnapshot {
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
    ...(row.size_bytes !== null ? { sizeBytes: Number(row.size_bytes) } : {}),
  };
}
