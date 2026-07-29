import {
  type ClaimMonitoringRunInput,
  type ClaimMonitoringRunResult,
  type CompleteMonitoringRunInput,
  type FailMonitoringRunInput,
  type FindMonitoringRunsInput,
  type FindDueMonitoringRunsInput,
  type MonitoringRunQueryRepository,
  type MonitoringRunRecord,
  type MonitoringRunRepository,
  type MonitoringRunSkipReason,
  type MonitoringRunStatus,
  type MonitoringRunSummaryMetrics,
  type MonitoringRunTrigger,
  type SummarizeMonitoringRunsInput,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface MonitoringRunRow extends QueryResultRow {
  attempt_count: number;
  derivative_file_id: null | string;
  error_code: null | string;
  finished_at: Date | null | string;
  id: string;
  idempotency_key: string;
  matches_received: null | number;
  provider: string;
  recorded: null | number;
  skip_reason: MonitoringRunSkipReason | null;
  started_at: Date | string;
  status: MonitoringRunStatus;
  trigger: MonitoringRunTrigger;
  updated_at: Date | string;
  work_id: string;
  workspace_id: string;
}

interface WorkspaceIdRow extends QueryResultRow {
  id: string;
}

interface WorkCandidateRow extends QueryResultRow {
  id: string;
}

interface MonitoringRunSummaryRow extends QueryResultRow {
  average_duration_ms: null | string;
  completed_count: string;
  failed_count: string;
  matches_received: string;
  recorded: string;
  running_count: string;
  skipped_count: string;
  total: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  work_id,
  provider,
  trigger,
  idempotency_key,
  status,
  attempt_count,
  derivative_file_id,
  matches_received,
  recorded,
  skip_reason,
  error_code,
  started_at,
  finished_at,
  updated_at
`;

export class PostgresMonitoringRunRepository
  implements MonitoringRunRepository, MonitoringRunQueryRepository
{
  constructor(private readonly pool: Pool) {}

  async claim(
    input: ClaimMonitoringRunInput,
  ): Promise<ClaimMonitoringRunResult> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        await client.query(
          `
            SELECT pg_advisory_xact_lock(
              hashtext($1),
              hashtext($2)
            )
          `,
          [
            input.workspaceId,
            `${input.workId}:${input.provider}`,
          ],
        );
        await client.query(
          `
            UPDATE monitoring_runs
            SET
              status = 'failed',
              error_code = 'lease_expired',
              finished_at = $4,
              updated_at = $4
            WHERE workspace_id = $1
              AND work_id = $2
              AND provider = $3
              AND status = 'running'
              AND updated_at <= $5
          `,
          [
            input.workspaceId,
            input.workId,
            input.provider,
            input.startedAt,
            input.reclaimBefore,
          ],
        );
        const active = await client.query<MonitoringRunRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_runs
            WHERE workspace_id = $1
              AND work_id = $2
              AND provider = $3
              AND status = 'running'
          `,
          [
            input.workspaceId,
            input.workId,
            input.provider,
          ],
        );

        if (active.rows[0]) {
          return {
            acquired: false,
            reason: "in_progress",
            run: mapMonitoringRun(active.rows[0]),
          };
        }

        const result = await client.query<MonitoringRunRow>(
          `
            INSERT INTO monitoring_runs (
              id,
              workspace_id,
              work_id,
              provider,
              trigger,
              idempotency_key,
              status,
              attempt_count,
              started_at,
              updated_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, 'running', 1, $7, $7
            )
            ON CONFLICT (
              workspace_id,
              work_id,
              provider,
              idempotency_key
            )
            DO UPDATE SET
              status = 'running',
              attempt_count = monitoring_runs.attempt_count + 1,
              derivative_file_id = NULL,
              matches_received = NULL,
              recorded = NULL,
              skip_reason = NULL,
              error_code = NULL,
              started_at = EXCLUDED.started_at,
              finished_at = NULL,
              updated_at = EXCLUDED.updated_at
            WHERE monitoring_runs.status = 'failed'
               OR (
                 monitoring_runs.status = 'running'
                 AND monitoring_runs.updated_at <= $8
               )
            RETURNING ${SELECT_COLUMNS}
          `,
          [
            input.id,
            input.workspaceId,
            input.workId,
            input.provider,
            input.trigger,
            input.idempotencyKey,
            input.startedAt,
            input.reclaimBefore,
          ],
        );
        const acquired = result.rows[0];

        if (acquired) {
          return {
            acquired: true,
            run: mapMonitoringRun(acquired),
          };
        }

        const existing = await client.query<MonitoringRunRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_runs
            WHERE workspace_id = $1
              AND work_id = $2
              AND provider = $3
              AND idempotency_key = $4
          `,
          [
            input.workspaceId,
            input.workId,
            input.provider,
            input.idempotencyKey,
          ],
        );
        const row = existing.rows[0];

        if (!row) {
          throw new Error(
            "모니터링 실행 claim 결과를 복원할 수 없습니다.",
          );
        }

        return {
          acquired: false,
          reason:
            row.status === "running"
              ? "in_progress"
              : "already_finished",
          run: mapMonitoringRun(row),
        };
      },
    );
  }

  async complete(
    workspaceId: string,
    runId: string,
    input: CompleteMonitoringRunInput,
  ): Promise<MonitoringRunRecord> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result =
          input.status === "completed"
            ? await client.query<MonitoringRunRow>(
                `
                  UPDATE monitoring_runs
                  SET
                    status = 'completed',
                    derivative_file_id = $3,
                    matches_received = $4,
                    recorded = $5,
                    finished_at = $6,
                    updated_at = $7
                  WHERE workspace_id = $1
                    AND id = $2
                    AND status = 'running'
                  RETURNING ${SELECT_COLUMNS}
                `,
                [
                  workspaceId,
                  runId,
                  input.derivativeFileId,
                  input.matchesReceived,
                  input.recorded,
                  input.finishedAt,
                  input.updatedAt,
                ],
              )
            : await client.query<MonitoringRunRow>(
                `
                  UPDATE monitoring_runs
                  SET
                    status = 'skipped',
                    skip_reason = $3,
                    finished_at = $4,
                    updated_at = $5
                  WHERE workspace_id = $1
                    AND id = $2
                    AND status = 'running'
                  RETURNING ${SELECT_COLUMNS}
                `,
                [
                  workspaceId,
                  runId,
                  input.reason,
                  input.finishedAt,
                  input.updatedAt,
                ],
              );

        return requiredRow(result.rows[0], "완료");
      },
    );
  }

  async fail(
    workspaceId: string,
    runId: string,
    input: FailMonitoringRunInput,
  ): Promise<MonitoringRunRecord> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringRunRow>(
          `
            UPDATE monitoring_runs
            SET
              status = 'failed',
              error_code = $3,
              finished_at = $4,
              updated_at = $5
            WHERE workspace_id = $1
              AND id = $2
              AND status = 'running'
            RETURNING ${SELECT_COLUMNS}
          `,
          [
            workspaceId,
            runId,
            input.errorCode,
            input.finishedAt,
            input.updatedAt,
          ],
        );

        return requiredRow(result.rows[0], "실패");
      },
    );
  }

  async findById(
    workspaceId: string,
    runId: string,
  ): Promise<MonitoringRunRecord | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringRunRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_runs
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, runId],
        );

        return result.rows[0]
          ? mapMonitoringRun(result.rows[0])
          : null;
      },
    );
  }

  async findAll(
    input: FindMonitoringRunsInput,
  ): Promise<MonitoringRunRecord[]> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<MonitoringRunRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_runs
            WHERE workspace_id = $1
              AND started_at >= $2
              AND started_at <= $3
              AND ($4::text IS NULL OR work_id = $4)
              AND ($5::text IS NULL OR provider = $5)
              AND ($6::text IS NULL OR status = $6)
            ORDER BY started_at DESC, id DESC
            LIMIT $7
          `,
          [
            input.workspaceId,
            input.from,
            input.to,
            input.workId ?? null,
            input.provider ?? null,
            input.status ?? null,
            input.limit,
          ],
        );

        return result.rows.map(mapMonitoringRun);
      },
    );
  }

  async summarize(
    input: SummarizeMonitoringRunsInput,
  ): Promise<MonitoringRunSummaryMetrics> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<MonitoringRunSummaryRow>(
          `
            SELECT
              count(*)::text AS total,
              count(*) FILTER (
                WHERE status = 'running'
              )::text AS running_count,
              count(*) FILTER (
                WHERE status = 'completed'
              )::text AS completed_count,
              count(*) FILTER (
                WHERE status = 'skipped'
              )::text AS skipped_count,
              count(*) FILTER (
                WHERE status = 'failed'
              )::text AS failed_count,
              coalesce(sum(matches_received), 0)::text
                AS matches_received,
              coalesce(sum(recorded), 0)::text AS recorded,
              round(
                avg(
                  extract(epoch FROM (finished_at - started_at)) *
                  1000
                )
              )::text AS average_duration_ms
            FROM monitoring_runs
            WHERE workspace_id = $1
              AND started_at >= $2
              AND started_at <= $3
              AND ($4::text IS NULL OR work_id = $4)
              AND ($5::text IS NULL OR provider = $5)
          `,
          [
            input.workspaceId,
            input.from,
            input.to,
            input.workId ?? null,
            input.provider ?? null,
          ],
        );
        const row = result.rows[0];

        if (!row) {
          throw new Error("모니터링 실행 요약을 집계하지 못했습니다.");
        }

        return {
          averageDurationMs:
            row.average_duration_ms === null
              ? null
              : Number(row.average_duration_ms),
          matchesReceived: Number(row.matches_received),
          recorded: Number(row.recorded),
          statusCounts: {
            completed: Number(row.completed_count),
            failed: Number(row.failed_count),
            running: Number(row.running_count),
            skipped: Number(row.skipped_count),
          },
          total: Number(row.total),
        };
      },
    );
  }

  async findDue(
    input: FindDueMonitoringRunsInput,
  ): Promise<{ workId: string; workspaceId: string }[]> {
    const workspaces = await this.pool.query<WorkspaceIdRow>(
      "SELECT id FROM workspaces ORDER BY id ASC",
    );
    const candidates: {
      workId: string;
      workspaceId: string;
    }[] = [];

    for (const workspace of workspaces.rows) {
      const remaining = input.limit - candidates.length;

      if (remaining <= 0) {
        break;
      }

      const rows = await withWorkspaceTransaction(
        this.pool,
        workspace.id,
        async (client) =>
          client.query<WorkCandidateRow>(
            `
              SELECT work.id
              FROM works AS work
              WHERE work.workspace_id = $1
                AND work.status = 'active'
                AND EXISTS (
                  SELECT 1
                  FROM vault_files AS file
                  WHERE file.workspace_id = work.workspace_id
                    AND file.work_id = work.id
                    AND file.file_kind = 'source'
                    AND file.status = 'available'
                    AND file.derivative_object_key IS NOT NULL
                )
                AND NOT EXISTS (
                  SELECT 1
                  FROM monitoring_runs AS run
                  WHERE run.workspace_id = work.workspace_id
                    AND run.work_id = work.id
                    AND run.provider = $2
                    AND (
                      (
                        run.status IN ('completed', 'skipped')
                        AND run.finished_at > $3
                      ) OR (
                        run.status = 'running'
                        AND run.updated_at > $4
                      ) OR (
                        run.status = 'failed'
                        AND run.updated_at > $5
                      )
                    )
                )
              ORDER BY work.updated_at ASC, work.id ASC
              LIMIT $6
            `,
            [
              workspace.id,
              input.provider,
              input.dueBefore,
              input.reclaimBefore,
              input.retryBefore,
              remaining,
            ],
          ),
      );

      candidates.push(
        ...rows.rows.map((row) => ({
          workId: row.id,
          workspaceId: workspace.id,
        })),
      );
    }

    return candidates;
  }
}

function requiredRow(
  row: MonitoringRunRow | undefined,
  transition: string,
): MonitoringRunRecord {
  if (!row) {
    throw new Error(
      `running 상태의 모니터링 실행을 ${transition} 처리할 수 없습니다.`,
    );
  }

  return mapMonitoringRun(row);
}

function mapMonitoringRun(
  row: MonitoringRunRow,
): MonitoringRunRecord {
  const run: MonitoringRunRecord = {
    attemptCount: row.attempt_count,
    id: row.id,
    idempotencyKey: row.idempotency_key,
    provider: row.provider,
    startedAt: toIsoString(row.started_at),
    status: row.status,
    trigger: row.trigger,
    updatedAt: toIsoString(row.updated_at),
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };

  assign(run, "derivativeFileId", row.derivative_file_id);
  assign(run, "errorCode", row.error_code);
  assign(run, "skipReason", row.skip_reason);

  if (row.finished_at) {
    run.finishedAt = toIsoString(row.finished_at);
  }

  if (row.matches_received !== null) {
    run.matchesReceived = row.matches_received;
  }

  if (row.recorded !== null) {
    run.recorded = row.recorded;
  }

  return run;
}

function assign<
  TKey extends
    | "derivativeFileId"
    | "errorCode"
    | "skipReason",
>(
  target: MonitoringRunRecord,
  key: TKey,
  value: MonitoringRunRecord[TKey] | null,
): void {
  if (value !== null) {
    target[key] = value;
  }
}
