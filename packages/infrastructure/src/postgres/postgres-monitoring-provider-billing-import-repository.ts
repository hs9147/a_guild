import type {
  MonitoringProviderBillingImportMatchReason,
  MonitoringProviderBillingImportMatchStatus,
  MonitoringProviderBillingImportResponse,
  MonitoringProviderBillingImportRowResponse,
} from "@artist-guild/contracts";
import type {
  ListMonitoringProviderBillingImportsInput,
  MonitoringProviderBillingImportRepository,
  MonitoringProviderBillingImportSnapshot,
  SaveMonitoringProviderBillingImportResult,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface BillingImportRow extends QueryResultRow {
  ambiguous_row_count: number;
  id: string;
  imported_at: Date | string;
  imported_by_subject: string;
  matched_row_count: number;
  normalized_sha256: string;
  period_ended_at: Date | string;
  period_started_at: Date | string;
  provider: string;
  row_count: number;
  source_reference: string;
  source_sha256: string;
  unmatched_row_count: number;
  workspace_id: string;
}

interface BillingImportLineRow extends QueryResultRow {
  amount_micros: string;
  billable_units: number;
  candidate_call_count: number;
  currency: string;
  existing_billing_record_id: null | string;
  id: string;
  import_id: string;
  match_reason: MonitoringProviderBillingImportMatchReason;
  match_status: MonitoringProviderBillingImportMatchStatus;
  matched_call_id: null | string;
  provider_reference: string;
  provider_request_id: null | string;
  row_number: number;
  usage_ended_at: Date | null | string;
  usage_started_at: Date | null | string;
  workspace_id: string;
}

const IMPORT_COLUMNS = `
  id,
  workspace_id,
  provider,
  source_reference,
  source_sha256,
  normalized_sha256,
  period_started_at,
  period_ended_at,
  row_count,
  matched_row_count,
  ambiguous_row_count,
  unmatched_row_count,
  imported_by_subject,
  imported_at
`;

const ROW_COLUMNS = `
  id,
  workspace_id,
  import_id,
  row_number,
  provider_request_id,
  provider_reference,
  billable_units,
  amount_micros,
  currency,
  usage_started_at,
  usage_ended_at,
  match_status,
  match_reason,
  candidate_call_count,
  matched_call_id,
  existing_billing_record_id
`;

export class PostgresMonitoringProviderBillingImportRepository
  implements MonitoringProviderBillingImportRepository
{
  constructor(private readonly pool: Pool) {}

  async findAll(
    input: ListMonitoringProviderBillingImportsInput,
  ): Promise<MonitoringProviderBillingImportResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      input.workspaceId,
      async (client) => {
        const result = await client.query<BillingImportRow>(
          `
            SELECT ${IMPORT_COLUMNS}
            FROM monitoring_provider_billing_imports
            WHERE workspace_id = $1
              AND ($2::text IS NULL OR provider = $2)
            ORDER BY imported_at DESC, id DESC
            LIMIT $3
          `,
          [input.workspaceId, input.provider ?? null, input.limit],
        );
        return result.rows.map(mapImport);
      },
    );
  }

  async findById(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<BillingImportRow>(
          `
            SELECT ${IMPORT_COLUMNS}
            FROM monitoring_provider_billing_imports
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, importId],
        );
        return result.rows[0] ? mapImport(result.rows[0]) : null;
      },
    );
  }

  async findRows(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportRowResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      (client) => findRows(client, workspaceId, importId),
    );
  }

  async save(
    snapshot: MonitoringProviderBillingImportSnapshot,
  ): Promise<SaveMonitoringProviderBillingImportResult> {
    return withWorkspaceTransaction(
      this.pool,
      snapshot.record.workspaceId,
      async (client) => {
        const inserted = await client.query<BillingImportRow>(
          `
            INSERT INTO monitoring_provider_billing_imports (
              id, workspace_id, provider, source_reference,
              source_sha256, normalized_sha256,
              period_started_at, period_ended_at,
              row_count, matched_row_count, ambiguous_row_count,
              unmatched_row_count, imported_by_subject, imported_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              $9, $10, $11, $12, $13, $14
            )
            ON CONFLICT (workspace_id, provider, source_sha256) DO NOTHING
            RETURNING ${IMPORT_COLUMNS}
          `,
          [
            snapshot.record.id,
            snapshot.record.workspaceId,
            snapshot.record.provider,
            snapshot.record.sourceReference,
            snapshot.record.sourceSha256,
            snapshot.record.normalizedSha256,
            snapshot.record.periodStartedAt,
            snapshot.record.periodEndedAt,
            snapshot.record.rowCount,
            snapshot.record.matchedRowCount,
            snapshot.record.ambiguousRowCount,
            snapshot.record.unmatchedRowCount,
            snapshot.record.importedBySubject,
            snapshot.record.importedAt,
          ],
        );
        const created = inserted.rows[0];

        if (created) {
          await client.query(
            `
              INSERT INTO monitoring_provider_billing_import_rows (
                id, workspace_id, import_id, row_number,
                provider_request_id, provider_reference,
                billable_units, amount_micros, currency,
                usage_started_at, usage_ended_at,
                match_status, match_reason, candidate_call_count,
                matched_call_id, existing_billing_record_id
              )
              SELECT
                row.id,
                row.workspace_id,
                row.import_id,
                row.row_number,
                row.provider_request_id,
                row.provider_reference,
                row.billable_units,
                row.amount_micros::numeric,
                row.currency,
                row.usage_started_at::timestamptz,
                row.usage_ended_at::timestamptz,
                row.match_status,
                row.match_reason,
                row.candidate_call_count,
                row.matched_call_id,
                row.existing_billing_record_id
              FROM jsonb_to_recordset($1::jsonb) AS row(
                id text,
                workspace_id text,
                import_id text,
                row_number integer,
                provider_request_id text,
                provider_reference text,
                billable_units integer,
                amount_micros text,
                currency text,
                usage_started_at text,
                usage_ended_at text,
                match_status text,
                match_reason text,
                candidate_call_count integer,
                matched_call_id text,
                existing_billing_record_id text
              )
            `,
            [
              JSON.stringify(
                snapshot.rows.map((row) => ({
                  amount_micros: row.amountMicros,
                  billable_units: row.billableUnits,
                  candidate_call_count: row.candidateCallCount,
                  currency: row.currency,
                  existing_billing_record_id:
                    row.existingBillingRecordId ?? null,
                  id: row.id,
                  import_id: row.importId,
                  match_reason: row.matchReason,
                  match_status: row.matchStatus,
                  matched_call_id: row.matchedCallId ?? null,
                  provider_reference: row.providerReference,
                  provider_request_id: row.providerRequestId ?? null,
                  row_number: row.rowNumber,
                  usage_ended_at: row.usageEndedAt ?? null,
                  usage_started_at: row.usageStartedAt ?? null,
                  workspace_id: row.workspaceId,
                })),
              ),
            ],
          );
          return {
            created: true,
            record: mapImport(created),
            rows: await findRows(
              client,
              created.workspace_id,
              created.id,
            ),
          };
        }

        const existing = await client.query<BillingImportRow>(
          `
            SELECT ${IMPORT_COLUMNS}
            FROM monitoring_provider_billing_imports
            WHERE workspace_id = $1
              AND provider = $2
              AND source_sha256 = $3
          `,
          [
            snapshot.record.workspaceId,
            snapshot.record.provider,
            snapshot.record.sourceSha256,
          ],
        );
        const record = existing.rows[0];
        if (!record) {
          throw new Error(
            "청구 export 중복 저장 결과를 복원할 수 없습니다.",
          );
        }
        return {
          created: false,
          record: mapImport(record),
          rows: await findRows(
            client,
            record.workspace_id,
            record.id,
          ),
        };
      },
    );
  }
}

async function findRows(
  client: PoolClient,
  workspaceId: string,
  importId: string,
): Promise<MonitoringProviderBillingImportRowResponse[]> {
  const result = await client.query<BillingImportLineRow>(
    `
      SELECT ${ROW_COLUMNS}
      FROM monitoring_provider_billing_import_rows
      WHERE workspace_id = $1 AND import_id = $2
      ORDER BY row_number ASC, id ASC
    `,
    [workspaceId, importId],
  );
  return result.rows.map(mapImportRow);
}

function mapImport(row: BillingImportRow): MonitoringProviderBillingImportResponse {
  return {
    ambiguousRowCount: row.ambiguous_row_count,
    id: row.id,
    importedAt: toIsoString(row.imported_at),
    importedBySubject: row.imported_by_subject,
    matchedRowCount: row.matched_row_count,
    normalizedSha256: row.normalized_sha256,
    periodEndedAt: toIsoString(row.period_ended_at),
    periodStartedAt: toIsoString(row.period_started_at),
    provider: row.provider,
    rowCount: row.row_count,
    sourceReference: row.source_reference,
    sourceSha256: row.source_sha256,
    unmatchedRowCount: row.unmatched_row_count,
    workspaceId: row.workspace_id,
  };
}

function mapImportRow(
  row: BillingImportLineRow,
): MonitoringProviderBillingImportRowResponse {
  const result: MonitoringProviderBillingImportRowResponse = {
    amountMicros: row.amount_micros,
    billableUnits: row.billable_units,
    candidateCallCount: row.candidate_call_count,
    currency: row.currency,
    id: row.id,
    importId: row.import_id,
    matchReason: row.match_reason,
    matchStatus: row.match_status,
    providerReference: row.provider_reference,
    rowNumber: row.row_number,
    workspaceId: row.workspace_id,
  };
  if (row.provider_request_id !== null) {
    result.providerRequestId = row.provider_request_id;
  }
  if (row.matched_call_id !== null) {
    result.matchedCallId = row.matched_call_id;
    result.recommendedReconciliation = {
      amountMicros: row.amount_micros,
      billableUnits: row.billable_units,
      currency: row.currency,
      providerReference: row.provider_reference,
      status: "billed",
    };
  }
  if (row.existing_billing_record_id !== null) {
    result.existingBillingRecordId = row.existing_billing_record_id;
  }
  if (row.usage_ended_at !== null) {
    result.usageEndedAt = toIsoString(row.usage_ended_at);
  }
  if (row.usage_started_at !== null) {
    result.usageStartedAt = toIsoString(row.usage_started_at);
  }
  return result;
}
