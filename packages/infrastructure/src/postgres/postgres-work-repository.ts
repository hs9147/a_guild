import type {
  WorkMetadataRevisionResponse,
  WorkResponse,
  WorkStatus,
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
  authored_at: Date | string | null;
  created_at: Date | string;
  created_by_subject: string;
  current_revision_number: number;
  description: null | string;
  first_published_at: Date | string | null;
  id: string;
  publication_urls: string[];
  status: WorkStatus;
  title: string;
  updated_at: Date | string;
  workspace_id: string;
}

interface RevisionRow extends QueryResultRow {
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
              created_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12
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
              updated_at = $10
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
            item.updatedAt,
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
    item.createdAt,
    item.updatedAt,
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
        changed_by_subject, changed_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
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
      revision.changedBySubject,
      revision.changedAt,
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
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    currentRevisionNumber: row.current_revision_number,
    id: row.id,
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
