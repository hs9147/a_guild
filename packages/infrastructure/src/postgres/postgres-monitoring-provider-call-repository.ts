import {
  type FindMonitoringProviderCallsInput,
  type FinishMonitoringProviderCallInput,
  type MonitoringProviderCallRecord,
  type MonitoringProviderCallRepository,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface MonitoringProviderCallRow extends QueryResultRow {
  currency: null | string;
  error_code: null | string;
  finished_at: Date | null | string;
  id: string;
  monitoring_run_id: string;
  pricing_version: null | string;
  provider: string;
  provider_request_id: null | string;
  requested_units: number;
  started_at: Date | string;
  status: MonitoringProviderCallRecord["status"];
  unit_type: string;
  unit_price_micros: null | string;
  updated_at: Date | string;
  work_id: string;
  workspace_id: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  work_id,
  monitoring_run_id,
  provider,
  provider_request_id,
  unit_type,
  requested_units,
  pricing_version,
  currency,
  unit_price_micros,
  status,
  error_code,
  started_at,
  finished_at,
  updated_at
`;

export class PostgresMonitoringProviderCallRepository
  implements MonitoringProviderCallRepository
{
  constructor(private readonly pool: Pool) {}

  async findAll(
    input: FindMonitoringProviderCallsInput,
  ): Promise<MonitoringProviderCallRecord[]> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<MonitoringProviderCallRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_provider_calls
            WHERE workspace_id = $1
              AND started_at >= $2
              AND started_at <= $3
              AND ($4::text IS NULL OR work_id = $4)
              AND ($5::text IS NULL OR provider = $5)
              AND ($6::text IS NULL OR status = $6)
              AND (
                $7::text IS NULL OR monitoring_run_id = $7
              )
              AND (
                $8::text IS NULL OR provider_request_id = $8
              )
            ORDER BY started_at DESC, id DESC
            LIMIT $9
          `,
          [
            input.workspaceId,
            input.from,
            input.to,
            input.workId ?? null,
            input.provider ?? null,
            input.status ?? null,
            input.monitoringRunId ?? null,
            input.providerRequestId ?? null,
            input.limit,
          ],
        );

        return result.rows.map(mapProviderCall);
      },
    );
  }

  async findById(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderCallRecord | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringProviderCallRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_provider_calls
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, callId],
        );

        return result.rows[0]
          ? mapProviderCall(result.rows[0])
          : null;
      },
    );
  }

  async findByProviderRequestIds(
    workspaceId: string,
    provider: string,
    providerRequestIds: readonly string[],
  ): Promise<MonitoringProviderCallRecord[]> {
    if (providerRequestIds.length === 0) return [];

    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringProviderCallRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM monitoring_provider_calls
            WHERE workspace_id = $1
              AND provider = $2
              AND provider_request_id = ANY($3::text[])
            ORDER BY started_at ASC, id ASC
          `,
          [workspaceId, provider, providerRequestIds],
        );
        return result.rows.map(mapProviderCall);
      },
    );
  }

  async start(call: MonitoringProviderCallRecord): Promise<void> {
    await withWorkspaceTransaction(
      this.pool,
      call.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO monitoring_provider_calls (
              id,
              workspace_id,
              work_id,
              monitoring_run_id,
              provider,
              unit_type,
              requested_units,
              pricing_version,
              currency,
              unit_price_micros,
              status,
              started_at,
              updated_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
              'started', $11, $11
            )
          `,
          [
            call.id,
            call.workspaceId,
            call.workId,
            call.monitoringRunId,
            call.provider,
            call.unitType,
            call.requestedUnits,
            call.pricingVersion ?? null,
            call.currency ?? null,
            call.unitPriceMicros ?? null,
            call.startedAt,
          ],
        );
      },
    );
  }

  async finish(
    workspaceId: string,
    callId: string,
    input: FinishMonitoringProviderCallInput,
  ): Promise<MonitoringProviderCallRecord> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<MonitoringProviderCallRow>(
          `
            UPDATE monitoring_provider_calls
            SET
              status = $3,
              error_code = $4,
              provider_request_id = $5,
              finished_at = $6,
              updated_at = $7
            WHERE workspace_id = $1
              AND id = $2
              AND status = 'started'
            RETURNING ${SELECT_COLUMNS}
          `,
          [
            workspaceId,
            callId,
            input.status,
            input.errorCode ?? null,
            input.providerRequestId ?? null,
            input.finishedAt,
            input.updatedAt,
          ],
        );
        const row = result.rows[0];

        if (!row) {
          throw new Error(
            "started 상태의 공급자 호출을 완료할 수 없습니다.",
          );
        }

        return mapProviderCall(row);
      },
    );
  }
}

function mapProviderCall(
  row: MonitoringProviderCallRow,
): MonitoringProviderCallRecord {
  const call: MonitoringProviderCallRecord = {
    id: row.id,
    monitoringRunId: row.monitoring_run_id,
    provider: row.provider,
    requestedUnits: row.requested_units,
    startedAt: toIsoString(row.started_at),
    status: row.status,
    unitType: row.unit_type,
    updatedAt: toIsoString(row.updated_at),
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };

  if (row.error_code !== null) {
    call.errorCode = row.error_code;
  }

  if (row.provider_request_id !== null) {
    call.providerRequestId = row.provider_request_id;
  }

  if (
    row.pricing_version !== null &&
    row.currency !== null &&
    row.unit_price_micros !== null
  ) {
    call.currency = row.currency;
    call.pricingVersion = row.pricing_version;
    call.unitPriceMicros = Number(row.unit_price_micros);
  }

  if (row.finished_at !== null) {
    call.finishedAt = toIsoString(row.finished_at);
  }

  return call;
}
