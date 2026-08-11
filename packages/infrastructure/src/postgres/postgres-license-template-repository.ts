import type {
  LicenseTemplate,
  LicenseTemplateRepository,
  OutboxEvent,
} from "@artist-guild/domain";
import type {
  LicenseDomainRule,
  LicenseTemplateResponse,
  LicenseTemplateRevisionResponse,
  LicenseTerms,
} from "@artist-guild/contracts";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface TemplateRow extends QueryResultRow {
  created_at: Date | string;
  created_by_subject: string;
  current_revision_number: number;
  default_validity_days: number;
  description: null | string;
  domains: LicenseDomainRule[];
  id: string;
  name: string;
  terms: LicenseTerms;
  updated_at: Date | string;
  workspace_id: string;
}

interface RevisionRow extends QueryResultRow {
  changed_at: Date | string;
  changed_by_subject: string;
  default_validity_days: number;
  description: null | string;
  domains: LicenseDomainRule[];
  name: string;
  revision_number: number;
  template_id: string;
  terms: LicenseTerms;
}

export class PostgresLicenseTemplateRepository
  implements LicenseTemplateRepository
{
  constructor(private readonly pool: Pool) {}

  findAllByWorkspace(
    workspaceId: string,
  ): Promise<LicenseTemplateResponse[]> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<TemplateRow>(
        `SELECT * FROM license_templates
         WHERE workspace_id = $1
         ORDER BY updated_at DESC, id DESC`,
        [workspaceId],
      );
      return hydrate(client, result.rows);
    });
  }

  findById(
    workspaceId: string,
    templateId: string,
  ): Promise<LicenseTemplateResponse | null> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<TemplateRow>(
        `SELECT * FROM license_templates
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, templateId],
      );
      const templates = await hydrate(client, result.rows);
      return templates[0] ?? null;
    });
  }

  async save(
    template: LicenseTemplate,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const item = template.snapshot();
    await withWorkspaceTransaction(this.pool, item.workspaceId, async (client) => {
      const current = await client.query<{ current_revision_number: number }>(
        `SELECT current_revision_number FROM license_templates
         WHERE workspace_id = $1 AND id = $2 FOR UPDATE`,
        [item.workspaceId, item.id],
      );
      const stored = current.rows[0];
      if (!stored) {
        await client.query(
          `INSERT INTO license_templates (
             id, workspace_id, name, description, default_validity_days,
             domains, terms, current_revision_number,
             created_by_subject, updated_by_subject, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12)`,
          currentValues(item),
        );
        await insertRevision(client, item, item.revisions[0]);
      } else {
        if (item.currentRevisionNumber !== stored.current_revision_number + 1) {
          throw new Error("라이선스 템플릿 리비전 전이가 올바르지 않습니다.");
        }
        const currentRevision = item.revisions.at(-1);
        await insertRevision(client, item, currentRevision);
        await client.query(
          `UPDATE license_templates SET
             name = $3, description = $4, default_validity_days = $5,
             domains = $6::jsonb, terms = $7::jsonb,
             current_revision_number = $8, updated_by_subject = $9,
             updated_at = $10
           WHERE workspace_id = $1 AND id = $2`,
          [
            item.workspaceId,
            item.id,
            item.name,
            item.description ?? null,
            item.defaultValidityDays,
            JSON.stringify(item.domains),
            JSON.stringify(item.terms),
            item.currentRevisionNumber,
            currentRevision?.changedBySubject,
            item.updatedAt,
          ],
        );
      }
      await insertOutboxEvents(client, events);
    });
  }
}

function currentValues(item: LicenseTemplateResponse): unknown[] {
  return [
    item.id,
    item.workspaceId,
    item.name,
    item.description ?? null,
    item.defaultValidityDays,
    JSON.stringify(item.domains),
    JSON.stringify(item.terms),
    item.currentRevisionNumber,
    item.createdBySubject,
    item.createdBySubject,
    item.createdAt,
    item.updatedAt,
  ];
}

async function insertRevision(
  client: PoolClient,
  template: LicenseTemplateResponse,
  revision: LicenseTemplateRevisionResponse | undefined,
): Promise<void> {
  if (!revision) throw new Error("라이선스 템플릿 리비전이 필요합니다.");
  await client.query(
    `INSERT INTO license_template_revisions (
       workspace_id, template_id, revision_number, name, description,
       default_validity_days, domains, terms, changed_by_subject, changed_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)`,
    [
      template.workspaceId,
      template.id,
      revision.revisionNumber,
      revision.name,
      revision.description ?? null,
      revision.defaultValidityDays,
      JSON.stringify(revision.domains),
      JSON.stringify(revision.terms),
      revision.changedBySubject,
      revision.changedAt,
    ],
  );
}

async function hydrate(
  client: PoolClient,
  rows: TemplateRow[],
): Promise<LicenseTemplateResponse[]> {
  if (rows.length === 0) return [];
  const revisions = await client.query<RevisionRow>(
    `SELECT * FROM license_template_revisions
     WHERE workspace_id = $1 AND template_id = ANY($2::text[])
     ORDER BY template_id, revision_number`,
    [rows[0]!.workspace_id, rows.map((row) => row.id)],
  );
  const grouped = new Map<string, LicenseTemplateRevisionResponse[]>();
  for (const row of revisions.rows) {
    const values = grouped.get(row.template_id) ?? [];
    values.push(mapRevision(row));
    grouped.set(row.template_id, values);
  }
  return rows.map((row) => mapTemplate(row, grouped.get(row.id) ?? []));
}

function mapTemplate(
  row: TemplateRow,
  revisions: LicenseTemplateRevisionResponse[],
): LicenseTemplateResponse {
  return {
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    currentRevisionNumber: row.current_revision_number,
    defaultValidityDays: row.default_validity_days,
    domains: structuredClone(row.domains),
    id: row.id,
    name: row.name,
    revisions,
    terms: structuredClone(row.terms),
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.description ? { description: row.description } : {}),
  };
}

function mapRevision(row: RevisionRow): LicenseTemplateRevisionResponse {
  return {
    changedAt: toIsoString(row.changed_at),
    changedBySubject: row.changed_by_subject,
    defaultValidityDays: row.default_validity_days,
    domains: structuredClone(row.domains),
    name: row.name,
    revisionNumber: row.revision_number,
    terms: structuredClone(row.terms),
    ...(row.description ? { description: row.description } : {}),
  };
}
