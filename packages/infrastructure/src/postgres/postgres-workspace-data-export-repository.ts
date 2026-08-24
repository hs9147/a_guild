import type { OutboxEvent, WorkspaceDataExportItem, WorkspaceDataExportRecord, WorkspaceDataExportRepository } from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";
import { insertOutboxEvents } from "./outbox-writer.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface ExportRow extends QueryResultRow { data: Record<string, unknown>; section: string; }

const SOURCES = [
  ["workspace", "workspaces", "ARRAY[]::text[]", "id = $1"],
  ["works", "works", "ARRAY[]::text[]"],
  ["work_metadata_revisions", "work_metadata_revisions", "ARRAY[]::text[]"],
  ["vault_files", "vault_files", "ARRAY['upload_object_key','source_object_key','derivative_object_key']::text[]"],
  ["detections", "detections", "ARRAY[]::text[]"],
  ["rights_cases", "rights_cases", "ARRAY[]::text[]"],
  ["case_timeline_events", "case_timeline_events", "ARRAY[]::text[]"],
  ["case_captures", "case_captures", "ARRAY['object_key']::text[]"],
  ["case_evidence_attachments", "case_evidence_attachments", "ARRAY['upload_object_key','object_key']::text[]"],
  ["case_responses", "case_responses", "ARRAY[]::text[]"],
  ["case_response_revisions", "case_response_revisions", "ARRAY[]::text[]"],
  ["case_response_deliveries", "case_response_deliveries", "ARRAY[]::text[]"],
  ["case_response_inbound_responses", "case_response_inbound_responses", "ARRAY[]::text[]"],
  ["evidence_packages", "evidence_packages", "ARRAY[]::text[]"],
  ["licenses", "licenses", "ARRAY[]::text[]"],
  ["license_domains", "license_domains", "ARRAY[]::text[]"],
  ["license_documents", "license_documents", "ARRAY[]::text[]"],
  ["license_acceptance_sessions", "license_acceptance_sessions", "ARRAY['token_hash','accepted_client_ip','accepted_user_agent']::text[]"],
  ["license_signature_envelopes", "license_signature_envelopes", "ARRAY['source_document_object_key','completed_document_object_key','completion_certificate_object_key']::text[]"],
  ["license_signature_envelope_events", "license_signature_envelope_events", "ARRAY[]::text[]"],
] as const;

export class PostgresWorkspaceDataExportRepository implements WorkspaceDataExportRepository {
  constructor(private readonly pool: Pool) {}
  listItems(workspaceId: string, limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100_001) throw new Error("데이터 export limit이 올바르지 않습니다.");
    const unions = SOURCES.map(([section, table, excluded, predicate]) => `SELECT '${section}'::text AS section, to_jsonb(t) - ${excluded} AS data FROM ${table} t WHERE ${predicate ?? "workspace_id = $1"}`).join(" UNION ALL ");
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<ExportRow>(`SELECT section, data FROM (${unions}) exported ORDER BY section, data->>'id' LIMIT $2`, [workspaceId, limit]);
      return result.rows.map((row) => ({ data: structuredClone(row.data), section: row.section }));
    });
  }
  async saveExport(record: WorkspaceDataExportRecord, event: OutboxEvent) {
    await withWorkspaceTransaction(this.pool, record.workspaceId, async (client) => {
      await client.query(`INSERT INTO workspace_data_exports (id, workspace_id, requested_by_subject_hash, format, record_count, section_counts, content_sha256, created_at) VALUES ($1,$2,$3,'ndjson',$4,$5::jsonb,$6,$7)`, [record.id, record.workspaceId, record.requestedBySubjectHash, record.recordCount, JSON.stringify(record.sectionCounts), record.contentSha256, record.createdAt]);
      await insertOutboxEvents(client, [event]);
    });
  }
}
