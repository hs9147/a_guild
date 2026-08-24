import type { OutboxEvent, WorkspaceRetentionPolicyRepository, WorkspaceRetentionPolicySnapshot } from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";
import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface Row extends QueryResultRow { active_license_retention_days: number; approved_at: Date; approved_by_subject: string; change_reason: string; evidence_package_retention_days: number; license_document_retention_days: number; revision: number; version: string; workspace_id: string }
const COLUMNS = "workspace_id,revision,version,active_license_retention_days,evidence_package_retention_days,license_document_retention_days,change_reason,approved_by_subject,approved_at";
export class PostgresWorkspaceRetentionPolicyRepository implements WorkspaceRetentionPolicyRepository {
  constructor(private readonly pool: Pool) {}
  async create(input: Omit<WorkspaceRetentionPolicySnapshot, "revision">, eventFactory: (revision: number) => OutboxEvent): Promise<WorkspaceRetentionPolicySnapshot> {
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      await client.query("SELECT id FROM workspaces WHERE id=$1 FOR UPDATE", [input.workspaceId]);
      const next = await client.query<{ revision: number }>("SELECT coalesce(max(revision),0)+1 AS revision FROM workspace_retention_policies WHERE workspace_id=$1", [input.workspaceId]);
      const revision = Number(next.rows[0]!.revision);
      const result = await client.query<Row>(`INSERT INTO workspace_retention_policies (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${COLUMNS}`, [input.workspaceId,revision,input.version,input.activeLicenseRetentionDays,input.evidencePackageRetentionDays,input.licenseDocumentRetentionDays,input.changeReason,input.approvedBySubject,input.approvedAt]);
      await insertOutboxEvents(client, [eventFactory(revision)]); return map(result.rows[0]!);
    });
  }
  async listByWorkspace(workspaceId: string): Promise<WorkspaceRetentionPolicySnapshot[]> { return withWorkspaceTransaction(this.pool, workspaceId, async (client) => (await client.query<Row>(`SELECT ${COLUMNS} FROM workspace_retention_policies WHERE workspace_id=$1 ORDER BY revision DESC`, [workspaceId])).rows.map(map)); }
}
function map(row: Row): WorkspaceRetentionPolicySnapshot { return { activeLicenseRetentionDays: row.active_license_retention_days, approvedAt: toIsoString(row.approved_at), approvedBySubject: row.approved_by_subject, changeReason: row.change_reason, evidencePackageRetentionDays: row.evidence_package_retention_days, licenseDocumentRetentionDays: row.license_document_retention_days, revision: row.revision, version: row.version, workspaceId: row.workspace_id }; }
