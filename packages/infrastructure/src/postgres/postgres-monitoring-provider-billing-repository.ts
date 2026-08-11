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
  correction_reason: null | string;
  created_at: Date | string;
  created_by_subject: string;
  currency: null | string;
  id: string;
  idempotency_key: null | string;
  monitoring_provider_call_id: string;
  note: null | string;
  provider_reference: null | string;
  reconciled_at: Date | string;
  revision_number: number;
  status: MonitoringProviderBillingRecordResponse["status"];
  supersedes_billing_record_id: null | string;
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
  revision_number,
  supersedes_billing_record_id,
  correction_reason,
  idempotency_key,
  created_by_subject,
  created_at
`;

export class PostgresMonitoringProviderBillingRepository
  implements MonitoringProviderBillingRepository
{
  constructor(private readonly pool: Pool) {}

  async appendCorrection(
    candidate: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    return withWorkspaceTransaction(
      this.pool,
      candidate.workspaceId,
      async (client) => {
        await client.query(
          `
            SELECT id
            FROM monitoring_provider_calls
            WHERE workspace_id = $1 AND id = $2
            FOR UPDATE
          `,
          [candidate.workspaceId, candidate.monitoringProviderCallId],
        );
        const idempotent =
          await client.query<MonitoringProviderBillingRow>(
            `
              SELECT ${SELECT_COLUMNS}
              FROM monitoring_provider_billing_records
              WHERE workspace_id = $1
                AND monitoring_provider_call_id = $2
                AND idempotency_key = $3
            `,
            [
              candidate.workspaceId,
              candidate.monitoringProviderCallId,
              candidate.idempotencyKey,
            ],
          );

        if (idempotent.rows[0]) {
          return {
            created: false,
            record: mapBillingRecord(idempotent.rows[0]),
          };
        }

        const latest =
          await client.query<MonitoringProviderBillingRow>(
            `
              SELECT ${SELECT_COLUMNS}
              FROM monitoring_provider_billing_records
              WHERE workspace_id = $1
                AND monitoring_provider_call_id = $2
              ORDER BY revision_number DESC
              LIMIT 1
            `,
            [candidate.workspaceId, candidate.monitoringProviderCallId],
          );
        const current = latest.rows[0];

        if (!current) {
          throw new Error(
            "최초 청구 대조 없이 정정 리비전을 저장할 수 없습니다.",
          );
        }

        const inserted =
          await client.query<MonitoringProviderBillingRow>(
            `
              INSERT INTO monitoring_provider_billing_records (
                id, workspace_id, monitoring_provider_call_id,
                status, provider_reference, billable_units,
                amount_micros, currency, note, reconciled_at,
                revision_number, supersedes_billing_record_id,
                correction_reason, idempotency_key,
                created_by_subject, created_at
              )
              VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                $11, $12, $13, $14, $15, $16
              )
              RETURNING ${SELECT_COLUMNS}
            `,
            [
              candidate.id,
              candidate.workspaceId,
              candidate.monitoringProviderCallId,
              candidate.status,
              candidate.providerReference ?? null,
              candidate.billableUnits,
              candidate.amountMicros ?? null,
              candidate.currency ?? null,
              candidate.note ?? null,
              candidate.reconciledAt,
              current.revision_number + 1,
              current.id,
              candidate.correctionReason,
              candidate.idempotencyKey,
              candidate.createdBySubject,
              candidate.createdAt,
            ],
          );

        if (!inserted.rows[0]) {
          throw new Error("청구 정정 리비전을 저장하지 못했습니다.");
        }

        return {
          created: true,
          record: mapBillingRecord(inserted.rows[0]),
        };
      },
    );
  }

  async findAllByCallId(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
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
                AND monitoring_provider_call_id = $2
              ORDER BY revision_number DESC, id DESC
            `,
            [workspaceId, callId],
          );

        return result.rows.map(mapBillingRecord);
      },
    );
  }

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
              SELECT DISTINCT ON (monitoring_provider_call_id)
                ${SELECT_COLUMNS}
              FROM monitoring_provider_billing_records
              WHERE workspace_id = $1
                AND monitoring_provider_call_id = ANY($2::text[])
              ORDER BY monitoring_provider_call_id, revision_number DESC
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
                revision_number,
                created_by_subject,
                created_at
              )
              VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $12
              )
              ON CONFLICT (
                workspace_id,
                monitoring_provider_call_id,
                revision_number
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
                AND revision_number = 1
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
    revisionNumber: row.revision_number,
    status: row.status,
    workspaceId: row.workspace_id,
  };

  if (row.correction_reason !== null) {
    record.correctionReason = row.correction_reason;
  }

  if (row.idempotency_key !== null) {
    record.idempotencyKey = row.idempotency_key;
  }

  if (row.supersedes_billing_record_id !== null) {
    record.supersedesBillingRecordId =
      row.supersedes_billing_record_id;
  }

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
