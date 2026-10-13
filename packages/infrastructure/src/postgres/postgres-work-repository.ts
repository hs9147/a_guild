import type {
  WorkAiClassification,
  WorkMetadataRevisionResponse,
  WorkResponse,
  WorkStatus,
  WorkMedium,
  WorkContributor,
} from "@artist-guild/contracts";
import type {
  OutboxEvent,
  Work,
  WorkRepository,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface WorkRow extends QueryResultRow {
  medium: WorkMedium;
  contributors: WorkContributor[];
  ai_classification: WorkAiClassification;
  ai_declared_at: Date | string;
  ai_declared_by_subject: string;
  ai_process_note: null | string;
  ai_tools: string[];
  authored_at: Date | string | null;
  created_at: Date | string;
  created_by_subject: string;
  current_revision_number: number;
  description: null | string;
  first_published_at: Date | string | null;
  id: string;
  monitoring_configuration_changed_at: Date | string;
  monitoring_configuration_changed_by_subject: string;
  monitoring_enabled: boolean;
  monitoring_interval_minutes: number;
  publication_urls: string[];
  status: WorkStatus;
  title: string;
  updated_at: Date | string;
  workspace_id: string;
}

interface RevisionRow extends QueryResultRow {
  medium: WorkMedium;
  contributors: WorkContributor[];
  ai_classification: WorkAiClassification;
  ai_declared_at: Date | string;
  ai_declared_by_subject: string;
  ai_process_note: null | string;
  ai_tools: string[];
  authored_at: Date | string | null;
  changed_at: Date | string;
  changed_by_subject: string;
  description: null | string;
  first_published_at: Date | string | null;
  publication_urls: string[];
  revision_number: number;
  title: string;
  work_id: string;
}

export class PostgresWorkRepository implements WorkRepository {
  constructor(private readonly pool: Pool) {}

  findAllByWorkspace(workspaceId: string): Promise<WorkResponse[]> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<WorkRow>(
        `
          SELECT *
          FROM works
          WHERE workspace_id = $1
          ORDER BY updated_at DESC, id DESC
        `,
        [workspaceId],
      );
      return hydrateWorks(client, result.rows);
    });
  }

  findPageByWorkspace(input: { after?: { id: string; updatedAt: string }; limit: number; workspaceId: string }): Promise<WorkResponse[]> {
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const result = await client.query<WorkRow>(
        `SELECT * FROM works WHERE workspace_id = $1
         AND ($2::timestamptz IS NULL OR (updated_at, id) < ($2::timestamptz, $3::text))
         ORDER BY updated_at DESC, id DESC LIMIT $4`,
        [input.workspaceId, input.after?.updatedAt ?? null, input.after?.id ?? null, input.limit],
      );
      return hydrateWorks(client, result.rows);
    });
  }

  findById(workspaceId: string, id: string): Promise<WorkResponse | null> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<WorkRow>(
        `
          SELECT *
          FROM works
          WHERE workspace_id = $1 AND id = $2
        `,
        [workspaceId, id],
      );
      const hydrated = await hydrateWorks(client, result.rows);
      return hydrated[0] ?? null;
    });
  }

  async save(
    work: Work,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const item = work.snapshot();
    await withWorkspaceTransaction(this.pool, item.workspaceId, async (client) => {
      const current = await client.query<{ current_revision_number: number }>(
        `
          SELECT current_revision_number
          FROM works
          WHERE workspace_id = $1 AND id = $2
          FOR UPDATE
        `,
        [item.workspaceId, item.id],
      );
      const stored = current.rows[0];
      if (!stored) {
        if (item.currentRevisionNumber !== 1) {
          throw new Error("새 작품의 provenance 리비전은 1이어야 합니다.");
        }
        await client.query(
          `
            INSERT INTO works (
              id, workspace_id, title, description, status,
              created_by_subject, current_revision_number,
              authored_at, first_published_at, publication_urls,
              ai_classification, ai_tools, ai_process_note,
              ai_declared_by_subject, ai_declared_at,
              monitoring_enabled, monitoring_interval_minutes,
              monitoring_configuration_changed_at,
              monitoring_configuration_changed_by_subject,
              created_at, updated_at, medium, contributors
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb,
              $11, $12::jsonb, $13, $14, $15, $16, $17, $18, $19,
              $20, $21, $22, $23::jsonb
            )
          `,
          workValues(item),
        );
        await insertRevision(client, item.workspaceId, item.id, item.revisions[0]);
      } else {
        if (item.currentRevisionNumber === stored.current_revision_number + 1) {
          await insertRevision(
            client,
            item.workspaceId,
            item.id,
            requiredRevision(item),
          );
        } else if (item.currentRevisionNumber !== stored.current_revision_number) {
          throw new Error("작품 provenance 리비전 전이가 올바르지 않습니다.");
        }
        const updated = await client.query(
          `
            UPDATE works SET
              title = $3,
              description = $4,
              status = $5,
              current_revision_number = $6,
              authored_at = $7,
              first_published_at = $8,
              publication_urls = $9::jsonb,
              ai_classification = $10,
              ai_tools = $11::jsonb,
              ai_process_note = $12,
              ai_declared_by_subject = $13,
              ai_declared_at = $14,
              monitoring_enabled = CASE WHEN $20::boolean
                THEN $15 ELSE works.monitoring_enabled END,
              monitoring_interval_minutes = CASE WHEN $20::boolean
                THEN $16 ELSE works.monitoring_interval_minutes END,
              monitoring_configuration_changed_at = CASE WHEN $20::boolean
                THEN $17 ELSE works.monitoring_configuration_changed_at END,
              monitoring_configuration_changed_by_subject = CASE WHEN $20::boolean
                THEN $18 ELSE works.monitoring_configuration_changed_by_subject END,
              updated_at = GREATEST(works.updated_at, $19),
              medium = $21,
              contributors = $22::jsonb
            WHERE workspace_id = $1 AND id = $2
            RETURNING id
          `,
          [
            item.workspaceId,
            item.id,
            item.title,
            item.description ?? null,
            item.status,
            item.currentRevisionNumber,
            item.authoredAt ?? null,
            item.firstPublishedAt ?? null,
            JSON.stringify(item.publicationUrls),
            item.aiDisclosure.classification,
            JSON.stringify(item.aiDisclosure.tools),
            item.aiDisclosure.processNote ?? null,
            item.aiDisclosure.declaredBySubject,
            item.aiDisclosure.declaredAt,
            item.monitoringEnabled,
            item.monitoringIntervalMinutes,
            item.monitoringConfigurationChangedAt,
            item.monitoringConfigurationChangedBySubject,
            item.updatedAt,
            events.some(
              (event) => event.type === "work.monitoring.configured",
            ),
            item.medium,
            JSON.stringify(item.contributors),
          ],
        );
        if (updated.rowCount !== 1) {
          throw new Error("작품 저장 대상을 찾을 수 없습니다.");
        }
      }
      await insertOutboxEvents(client, events);
    });
  }
}

function workValues(item: WorkResponse): unknown[] {
  return [
    item.id,
    item.workspaceId,
    item.title,
    item.description ?? null,
    item.status,
    item.createdBySubject,
    item.currentRevisionNumber,
    item.authoredAt ?? null,
    item.firstPublishedAt ?? null,
    JSON.stringify(item.publicationUrls),
    item.aiDisclosure.classification,
    JSON.stringify(item.aiDisclosure.tools),
    item.aiDisclosure.processNote ?? null,
    item.aiDisclosure.declaredBySubject,
    item.aiDisclosure.declaredAt,
    item.monitoringEnabled,
    item.monitoringIntervalMinutes,
    item.monitoringConfigurationChangedAt,
    item.monitoringConfigurationChangedBySubject,
    item.createdAt,
    item.updatedAt,
    item.medium,
    JSON.stringify(item.contributors),
  ];
}

async function insertRevision(
  client: PoolClient,
  workspaceId: string,
  workId: string,
  revision: WorkMetadataRevisionResponse | undefined,
): Promise<void> {
  if (!revision) throw new Error("작품 provenance 리비전을 찾을 수 없습니다.");
  await client.query(
    `
      INSERT INTO work_metadata_revisions (
        workspace_id, work_id, revision_number, title, description,
        authored_at, first_published_at, publication_urls,
        ai_classification, ai_tools, ai_process_note,
        ai_declared_by_subject, ai_declared_at,
        changed_by_subject, changed_at, medium, contributors
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8::jsonb,
        $9, $10::jsonb, $11, $12, $13, $14, $15, $16, $17::jsonb
      )
    `,
    [
      workspaceId,
      workId,
      revision.revisionNumber,
      revision.title,
      revision.description ?? null,
      revision.authoredAt ?? null,
      revision.firstPublishedAt ?? null,
      JSON.stringify(revision.publicationUrls),
      revision.aiDisclosure.classification,
      JSON.stringify(revision.aiDisclosure.tools),
      revision.aiDisclosure.processNote ?? null,
      revision.aiDisclosure.declaredBySubject,
      revision.aiDisclosure.declaredAt,
      revision.changedBySubject,
      revision.changedAt,
      revision.medium,
      JSON.stringify(revision.contributors),
    ],
  );
}

function requiredRevision(item: WorkResponse): WorkMetadataRevisionResponse {
  const revision = item.revisions.find(
    (candidate) => candidate.revisionNumber === item.currentRevisionNumber,
  );
  if (!revision) throw new Error("현재 작품 provenance 리비전을 찾을 수 없습니다.");
  return revision;
}

async function hydrateWorks(
  client: PoolClient,
  rows: WorkRow[],
): Promise<WorkResponse[]> {
  if (rows.length === 0) return [];
  const revisions = await client.query<RevisionRow>(
    `
      SELECT *
      FROM work_metadata_revisions
      WHERE workspace_id = $1 AND work_id = ANY($2::text[])
      ORDER BY work_id ASC, revision_number ASC
    `,
    [rows[0]!.workspace_id, rows.map((row) => row.id)],
  );
  const byWork = new Map<string, WorkMetadataRevisionResponse[]>();
  for (const row of revisions.rows) {
    const items = byWork.get(row.work_id) ?? [];
    items.push(mapRevision(row));
    byWork.set(row.work_id, items);
  }
  return rows.map((row) => mapWork(row, byWork.get(row.id) ?? []));
}

function mapWork(
  row: WorkRow,
  revisions: WorkMetadataRevisionResponse[],
): WorkResponse {
  const work: WorkResponse = {
    medium: row.medium,
    contributors: structuredClone(row.contributors),
    aiDisclosure: {
      classification: row.ai_classification,
      declaredAt: toIsoString(row.ai_declared_at),
      declaredBySubject: row.ai_declared_by_subject,
      tools: [...row.ai_tools],
      ...(row.ai_process_note ? { processNote: row.ai_process_note } : {}),
    },
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    currentRevisionNumber: row.current_revision_number,
    id: row.id,
    monitoringConfigurationChangedAt: toIsoString(
      row.monitoring_configuration_changed_at,
    ),
    monitoringConfigurationChangedBySubject:
      row.monitoring_configuration_changed_by_subject,
    monitoringEnabled: row.monitoring_enabled,
    monitoringIntervalMinutes: row.monitoring_interval_minutes,
    publicationUrls: [...row.publication_urls],
    revisions,
    status: row.status,
    title: row.title,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
  };
  if (row.description) work.description = row.description;
  if (row.authored_at) work.authoredAt = toIsoString(row.authored_at);
  if (row.first_published_at) {
    work.firstPublishedAt = toIsoString(row.first_published_at);
  }
  return work;
}

function mapRevision(row: RevisionRow): WorkMetadataRevisionResponse {
  const revision: WorkMetadataRevisionResponse = {
    medium: row.medium,
    contributors: structuredClone(row.contributors),
    aiDisclosure: {
      classification: row.ai_classification,
      declaredAt: toIsoString(row.ai_declared_at),
      declaredBySubject: row.ai_declared_by_subject,
      tools: [...row.ai_tools],
      ...(row.ai_process_note ? { processNote: row.ai_process_note } : {}),
    },
    changedAt: toIsoString(row.changed_at),
    changedBySubject: row.changed_by_subject,
    publicationUrls: [...row.publication_urls],
    revisionNumber: row.revision_number,
    title: row.title,
  };
  if (row.description) revision.description = row.description;
  if (row.authored_at) revision.authoredAt = toIsoString(row.authored_at);
  if (row.first_published_at) {
    revision.firstPublishedAt = toIsoString(row.first_published_at);
  }
  return revision;
}
