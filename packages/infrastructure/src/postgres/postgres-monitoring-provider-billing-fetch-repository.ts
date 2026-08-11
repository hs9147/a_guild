import type {
  MonitoringProviderBillingFetchConfigurationResponse,
  MonitoringProviderBillingFetchRunResponse,
  MonitoringProviderBillingFetchRunStatus,
} from "@artist-guild/contracts";
import {
  DomainConflictError,
  type ClaimMonitoringProviderBillingFetchRunInput,
  type ClaimMonitoringProviderBillingFetchRunResult,
  type CompleteMonitoringProviderBillingFetchRunInput,
  type FailMonitoringProviderBillingFetchRunInput,
  type MonitoringProviderBillingFetchConfigurationCursor,
  type MonitoringProviderBillingFetchRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface BillingFetchConfigurationRow extends QueryResultRow {
  auth_secret_reference: null | string;
  created_at: Date | string;
  created_by_subject: string;
  enabled: boolean;
  endpoint_url: string;
  id: string;
  interval_ms: string;
  lookback_ms: string;
  provider: string;
  updated_at: Date | string;
  updated_by_subject: string;
  workspace_id: string;
}

interface BillingFetchRunRow extends QueryResultRow {
  attempt_count: number;
  billing_import_id: null | string;
  configuration_id: string;
  error_code: null | string;
  finished_at: Date | null | string;
  id: string;
  last_failed_at: Date | null | string;
  last_failure_code: null | string;
  period_ended_at: Date | string;
  period_started_at: Date | string;
  provider: string;
  started_at: Date | string;
  status: MonitoringProviderBillingFetchRunStatus;
  updated_at: Date | string;
  workspace_id: string;
}

interface WorkspaceIdRow extends QueryResultRow {
  id: string;
}

const CONFIGURATION_COLUMNS = `
  id,
  workspace_id,
  provider,
  endpoint_url,
  auth_secret_reference,
  interval_ms,
  lookback_ms,
  enabled,
  created_by_subject,
  updated_by_subject,
  created_at,
  updated_at
`;

const RUN_COLUMNS = `
  id,
  workspace_id,
  configuration_id,
  provider,
  period_started_at,
  period_ended_at,
  status,
  attempt_count,
  billing_import_id,
  error_code,
  last_failure_code,
  last_failed_at,
  started_at,
  finished_at,
  updated_at
`;

export class PostgresMonitoringProviderBillingFetchRepository
  implements MonitoringProviderBillingFetchRepository
{
  constructor(private readonly pool: Pool) {}

  async createConfiguration(
    record: MonitoringProviderBillingFetchConfigurationResponse,
  ): Promise<void> {
    try {
      await withWorkspaceTransaction(
        this.pool,
        record.workspaceId,
        async (client) => {
          await client.query(
            `
              INSERT INTO monitoring_provider_billing_fetch_configurations (
                id, workspace_id, provider, endpoint_url,
                auth_secret_reference, interval_ms, lookback_ms, enabled,
                created_by_subject, updated_by_subject, created_at, updated_at
              ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
              )
            `,
            configurationValues(record),
          );
        },
      );
    } catch (error) {
      if (databaseErrorCode(error) === "23505") {
        throw new DomainConflictError(
          "같은 작업공간과 공급자의 청구 fetch 설정이 이미 있습니다.",
        );
      }
      throw error;
    }
  }

  async updateConfiguration(
    record: MonitoringProviderBillingFetchConfigurationResponse,
  ): Promise<void> {
    await withWorkspaceTransaction(
      this.pool,
      record.workspaceId,
      async (client) => {
        const result = await client.query(
          `
            UPDATE monitoring_provider_billing_fetch_configurations
            SET endpoint_url = $3,
                auth_secret_reference = $4,
                interval_ms = $5,
                lookback_ms = $6,
                enabled = $7,
                updated_by_subject = $8,
                updated_at = $9
            WHERE workspace_id = $1 AND id = $2
          `,
          [
            record.workspaceId,
            record.id,
            record.endpointUrl,
            record.authSecretReference ?? null,
            record.intervalMs,
            record.lookbackMs,
            record.enabled,
            record.updatedBySubject,
            record.updatedAt,
          ],
        );
        if (result.rowCount !== 1) {
          throw new Error("청구 fetch 설정을 갱신할 수 없습니다.");
        }
      },
    );
  }

  async findConfigurationById(
    workspaceId: string,
    configurationId: string,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<BillingFetchConfigurationRow>(
          `
            SELECT ${CONFIGURATION_COLUMNS}
            FROM monitoring_provider_billing_fetch_configurations
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, configurationId],
        );
        return result.rows[0]
          ? mapConfiguration(result.rows[0])
          : null;
      },
    );
  }

  async findAllConfigurations(
    workspaceId: string,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<BillingFetchConfigurationRow>(
          `
            SELECT ${CONFIGURATION_COLUMNS}
            FROM monitoring_provider_billing_fetch_configurations
            WHERE workspace_id = $1
            ORDER BY provider ASC, id ASC
          `,
          [workspaceId],
        );
        return result.rows.map(mapConfiguration);
      },
    );
  }

  async findEnabledConfigurations(
    limit: number,
    after?: MonitoringProviderBillingFetchConfigurationCursor,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse[]> {
    const workspaces = await this.pool.query<WorkspaceIdRow>(
      `
        SELECT id FROM workspaces
        WHERE status = 'active'
        ORDER BY id ASC
      `,
    );
    const orderedWorkspaces = rotateWorkspaces(workspaces.rows, after);
    const configurations:
      MonitoringProviderBillingFetchConfigurationResponse[] = [];
    const cursorWorkspaceExists = Boolean(
      after &&
        workspaces.rows.some(
          (workspace) => workspace.id === after.workspaceId,
        ),
    );
    for (const workspace of orderedWorkspaces) {
      const remaining = limit - configurations.length;
      if (remaining <= 0) break;
      const cursorConfigurationId =
        cursorWorkspaceExists && workspace.id === after?.workspaceId
          ? after.configurationId
          : undefined;
      const result = await withWorkspaceTransaction(
        this.pool,
        workspace.id,
        async (client) =>
          client.query<BillingFetchConfigurationRow>(
            `
              SELECT ${CONFIGURATION_COLUMNS}
              FROM monitoring_provider_billing_fetch_configurations
              WHERE workspace_id = $1 AND enabled = true
                AND ($3::text IS NULL OR id > $3)
              ORDER BY id ASC
              LIMIT $2
            `,
            [workspace.id, remaining, cursorConfigurationId ?? null],
          ),
      );
      configurations.push(...result.rows.map(mapConfiguration));
    }
    if (
      after &&
      cursorWorkspaceExists &&
      configurations.length < limit
    ) {
      const remaining = limit - configurations.length;
      const wrapped = await withWorkspaceTransaction(
        this.pool,
        after.workspaceId,
        async (client) =>
          client.query<BillingFetchConfigurationRow>(
            `
              SELECT ${CONFIGURATION_COLUMNS}
              FROM monitoring_provider_billing_fetch_configurations
              WHERE workspace_id = $1 AND enabled = true AND id <= $3
              ORDER BY id ASC
              LIMIT $2
            `,
            [after.workspaceId, remaining, after.configurationId],
          ),
      );
      configurations.push(...wrapped.rows.map(mapConfiguration));
    }
    return configurations;
  }

  async claimRun(
    input: ClaimMonitoringProviderBillingFetchRunInput,
  ): Promise<ClaimMonitoringProviderBillingFetchRunResult> {
    return withWorkspaceTransaction(
      this.pool,
      input.configuration.workspaceId,
      async (client) => {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
          [input.configuration.workspaceId, input.configuration.id],
        );
        const configuration =
          await client.query<BillingFetchConfigurationRow>(
            `
              SELECT ${CONFIGURATION_COLUMNS}
              FROM monitoring_provider_billing_fetch_configurations
              WHERE workspace_id = $1 AND id = $2 AND enabled = true
              FOR SHARE
            `,
            [input.configuration.workspaceId, input.configuration.id],
          );
        if (!configuration.rows[0]) {
          return {
            acquired: false,
            reason: "configuration_disabled",
          };
        }
        if (
          !sameConfiguration(
            mapConfiguration(configuration.rows[0]),
            input.configuration,
          )
        ) {
          return {
            acquired: false,
            reason: "configuration_changed",
          };
        }
        const inserted = await client.query<BillingFetchRunRow>(
          `
            INSERT INTO monitoring_provider_billing_fetch_runs (
              id, workspace_id, configuration_id, provider,
              period_started_at, period_ended_at, status, attempt_count,
              started_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, 'running', 1, $7, $7
            )
            ON CONFLICT (
              workspace_id, configuration_id,
              period_started_at, period_ended_at
            ) DO UPDATE SET
              status = 'running',
              attempt_count =
                monitoring_provider_billing_fetch_runs.attempt_count + 1,
              billing_import_id = NULL,
              error_code = NULL,
              started_at = EXCLUDED.started_at,
              finished_at = NULL,
              updated_at = EXCLUDED.updated_at
            WHERE (
              monitoring_provider_billing_fetch_runs.status = 'failed' AND
              monitoring_provider_billing_fetch_runs.updated_at <= $8
            ) OR (
              monitoring_provider_billing_fetch_runs.status = 'running' AND
              monitoring_provider_billing_fetch_runs.updated_at <= $9
            )
            RETURNING ${RUN_COLUMNS}
          `,
          [
            input.id,
            input.configuration.workspaceId,
            input.configuration.id,
            input.configuration.provider,
            input.periodStartedAt,
            input.periodEndedAt,
            input.startedAt,
            input.retryBefore,
            input.reclaimBefore,
          ],
        );
        if (inserted.rows[0]) {
          return { acquired: true, run: mapRun(inserted.rows[0]) };
        }
        const existing = await client.query<BillingFetchRunRow>(
          `
            SELECT ${RUN_COLUMNS}
            FROM monitoring_provider_billing_fetch_runs
            WHERE workspace_id = $1
              AND configuration_id = $2
              AND period_started_at = $3
              AND period_ended_at = $4
          `,
          [
            input.configuration.workspaceId,
            input.configuration.id,
            input.periodStartedAt,
            input.periodEndedAt,
          ],
        );
        const row = existing.rows[0];
        if (!row) {
          throw new Error("청구 fetch 실행 claim 결과를 복원할 수 없습니다.");
        }
        return {
          acquired: false,
          reason:
            row.status === "succeeded"
              ? "already_finished"
              : row.status === "running"
                ? "in_progress"
                : "retry_delayed",
          run: mapRun(row),
        };
      },
    );
  }

  async completeRun(
    input: CompleteMonitoringProviderBillingFetchRunInput,
  ): Promise<MonitoringProviderBillingFetchRunResponse> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<BillingFetchRunRow>(
          `
            UPDATE monitoring_provider_billing_fetch_runs
            SET status = 'succeeded',
                billing_import_id = $4,
                error_code = NULL,
                finished_at = $5,
                updated_at = $5
            WHERE workspace_id = $1 AND id = $2
              AND status = 'running' AND attempt_count = $3
            RETURNING ${RUN_COLUMNS}
          `,
          [
            input.workspaceId,
            input.runId,
            input.attemptCount,
            input.billingImportId,
            input.finishedAt,
          ],
        );
        return requiredRun(result.rows[0], "완료");
      },
    );
  }

  async failRun(
    input: FailMonitoringProviderBillingFetchRunInput,
  ): Promise<MonitoringProviderBillingFetchRunResponse> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<BillingFetchRunRow>(
          `
            UPDATE monitoring_provider_billing_fetch_runs
            SET status = 'failed',
                billing_import_id = NULL,
                error_code = $4,
                last_failure_code = $4,
                last_failed_at = $5,
                finished_at = $5,
                updated_at = $5
            WHERE workspace_id = $1 AND id = $2
              AND status = 'running' AND attempt_count = $3
            RETURNING ${RUN_COLUMNS}
          `,
          [
            input.workspaceId,
            input.runId,
            input.attemptCount,
            input.errorCode,
            input.failedAt,
          ],
        );
        return requiredRun(result.rows[0], "실패");
      },
    );
  }

  async findRuns(
    workspaceId: string,
    limit: number,
    configurationId?: string,
  ): Promise<MonitoringProviderBillingFetchRunResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<BillingFetchRunRow>(
          `
            SELECT ${RUN_COLUMNS}
            FROM monitoring_provider_billing_fetch_runs
            WHERE workspace_id = $1
              AND ($2::text IS NULL OR configuration_id = $2)
            ORDER BY started_at DESC, id DESC
            LIMIT $3
          `,
          [workspaceId, configurationId ?? null, limit],
        );
        return result.rows.map(mapRun);
      },
    );
  }
}

function configurationValues(
  record: MonitoringProviderBillingFetchConfigurationResponse,
) {
  return [
    record.id,
    record.workspaceId,
    record.provider,
    record.endpointUrl,
    record.authSecretReference ?? null,
    record.intervalMs,
    record.lookbackMs,
    record.enabled,
    record.createdBySubject,
    record.updatedBySubject,
    record.createdAt,
    record.updatedAt,
  ];
}

function mapConfiguration(
  row: BillingFetchConfigurationRow,
): MonitoringProviderBillingFetchConfigurationResponse {
  return {
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    enabled: row.enabled,
    endpointUrl: row.endpoint_url,
    id: row.id,
    intervalMs: Number(row.interval_ms),
    lookbackMs: Number(row.lookback_ms),
    provider: row.provider,
    updatedAt: toIsoString(row.updated_at),
    updatedBySubject: row.updated_by_subject,
    workspaceId: row.workspace_id,
    ...(row.auth_secret_reference
      ? { authSecretReference: row.auth_secret_reference }
      : {}),
  };
}

function mapRun(
  row: BillingFetchRunRow,
): MonitoringProviderBillingFetchRunResponse {
  return {
    attemptCount: row.attempt_count,
    configurationId: row.configuration_id,
    id: row.id,
    periodEndedAt: toIsoString(row.period_ended_at),
    periodStartedAt: toIsoString(row.period_started_at),
    provider: row.provider,
    startedAt: toIsoString(row.started_at),
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.billing_import_id
      ? { billingImportId: row.billing_import_id }
      : {}),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
    ...(row.finished_at
      ? { finishedAt: toIsoString(row.finished_at) }
      : {}),
    ...(row.last_failed_at
      ? { lastFailedAt: toIsoString(row.last_failed_at) }
      : {}),
    ...(row.last_failure_code
      ? { lastFailureCode: row.last_failure_code }
      : {}),
  };
}

function requiredRun(
  row: BillingFetchRunRow | undefined,
  transition: string,
): MonitoringProviderBillingFetchRunResponse {
  if (!row) {
    throw new Error(
      `running 청구 fetch 실행을 ${transition} 처리할 수 없습니다.`,
    );
  }
  return mapRun(row);
}

function databaseErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

function rotateWorkspaces(
  workspaces: WorkspaceIdRow[],
  after?: MonitoringProviderBillingFetchConfigurationCursor,
): WorkspaceIdRow[] {
  if (!after || workspaces.length < 2) return workspaces;
  let startIndex = workspaces.findIndex(
    (workspace) => workspace.id >= after.workspaceId,
  );
  if (startIndex < 0) startIndex = 0;
  return [
    ...workspaces.slice(startIndex),
    ...workspaces.slice(0, startIndex),
  ];
}

function sameConfiguration(
  current: MonitoringProviderBillingFetchConfigurationResponse,
  candidate: MonitoringProviderBillingFetchConfigurationResponse,
): boolean {
  return (
    current.id === candidate.id &&
    current.workspaceId === candidate.workspaceId &&
    current.provider === candidate.provider &&
    current.endpointUrl === candidate.endpointUrl &&
    current.authSecretReference === candidate.authSecretReference &&
    current.intervalMs === candidate.intervalMs &&
    current.lookbackMs === candidate.lookbackMs &&
    current.enabled === candidate.enabled &&
    current.createdBySubject === candidate.createdBySubject &&
    current.updatedBySubject === candidate.updatedBySubject &&
    current.createdAt === candidate.createdAt &&
    current.updatedAt === candidate.updatedAt
  );
}
