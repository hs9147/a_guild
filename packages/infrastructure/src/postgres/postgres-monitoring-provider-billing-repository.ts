import type { MonitoringProviderBillingRecordResponse } from "@artist-guild/contracts";
import type {
  MonitoringProviderBillingRepository,
  SaveMonitoringProviderBillingRecordResult,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface MonitoringProviderBillingRow extends QueryResultRow {
  amount_micros: null | string;
  billable_units: number;
  created_at: Date | string;
  created_by_subject: string;
  currency: null | string;
  id: string;
  monitoring_provider_call_id: string;
  note: null | string;
  provider_reference: null | string;
  reconciled_at: Date | string;
  status: MonitoringProviderBillingRecordResponse["status"];
  workspace_id: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  monitoring_provider_call_id,
  status,
  provider_reference,
  billable_units,
  amount_micros,
  currency,
  note,
  reconciled_at,
  created_by_subject,
  created_at
`;

export class PostgresMonitoringProviderBillingRepository
  implements MonitoringProviderBillingRepository
{
  constructor(private readonly pool: Pool) {}

  async findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    if (callIds.length === 0) {
      return [];
    }

    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result =
          await client.query<MonitoringProviderBillingRow>(
            `
              SELECT ${SELECT_COLUMNS}
              FROM monitoring_provider_billing_records
              WHERE workspace_id = $1
                AND monitoring_provider_call_id = ANY($2::text[])
              ORDER BY reconciled_at DESC, id DESC
            `,
            [workspaceId, callIds],
          );

        return result.rows.map(mapBillingRecord);
      },
    );
  }

  async save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    return withWorkspaceTransaction(
      this.pool,
      record.workspaceId,
      async (client) => {
        const inserted =
          await client.query<MonitoringProviderBillingRow>(
            `
              INSERT INTO monitoring_provider_billing_records (
                id,
                workspace_id,
                monitoring_provider_call_id,
                status,
                provider_reference,
                billable_units,
                amount_micros,
                currency,
                note,
                reconciled_at,
                created_by_subject,
                created_at
              )
              VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
              )
              ON CONFLICT (
                workspace_id,
                monitoring_provider_call_id
              ) DO NOTHING
              RETURNING ${SELECT_COLUMNS}
            `,
            [
              record.id,
              record.workspaceId,
              record.monitoringProviderCallId,
              record.status,
              record.providerReference ?? null,
              record.billableUnits,
              record.amountMicros ?? null,
              record.currency ?? null,
              record.note ?? null,
              record.reconciledAt,
              record.createdBySubject,
              record.createdAt,
            ],
          );
        const created = inserted.rows[0];

        if (created) {
          return {
            created: true,
            record: mapBillingRecord(created),
          };
        }

        const existing =
          await client.query<MonitoringProviderBillingRow>(
            `
              SELECT ${SELECT_COLUMNS}
              FROM monitoring_provider_billing_records
              WHERE workspace_id = $1
                AND monitoring_provider_call_id = $2
            `,
            [
              record.workspaceId,
              record.monitoringProviderCallId,
            ],
          );

        if (!existing.rows[0]) {
          throw new Error(
            "청구 대조 중복 저장 결과를 복원할 수 없습니다.",
          );
        }

        return {
          created: false,
          record: mapBillingRecord(existing.rows[0]),
        };
      },
    );
  }
}

function mapBillingRecord(
  row: MonitoringProviderBillingRow,
): MonitoringProviderBillingRecordResponse {
  const record: MonitoringProviderBillingRecordResponse = {
    billableUnits: row.billable_units,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    id: row.id,
    monitoringProviderCallId: row.monitoring_provider_call_id,
    reconciledAt: toIsoString(row.reconciled_at),
    status: row.status,
    workspaceId: row.workspace_id,
  };

  if (row.amount_micros !== null) {
    record.amountMicros = row.amount_micros;
  }

  if (row.currency !== null) {
    record.currency = row.currency;
  }

  if (row.note !== null) {
    record.note = row.note;
  }

  if (row.provider_reference !== null) {
    record.providerReference = row.provider_reference;
  }

  return record;
}
