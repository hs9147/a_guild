import type {
  CaseResponseChannel,
  CaseResponseRevisionResponse,
  CaseResponseStatus,
  CaseResponseType,
} from "@artist-guild/contracts";
import type {
  CaseResponse,
  CaseResponseRepository,
  CaseResponseSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface ResponseRow extends QueryResultRow {
  approved_at: Date | string | null;
  approved_by_subject: null | string;
  approved_revision_number: null | number;
  case_id: string;
  created_at: Date | string;
  created_by_subject: string;
  current_revision_number: number;
  id: string;
  response_type: CaseResponseType;
  status: CaseResponseStatus;
  updated_at: Date | string;
  workspace_id: string;
}

interface RevisionRow extends QueryResultRow {
  body: string;
  channel: CaseResponseChannel;
  created_at: Date | string;
  created_by_subject: string;
  recipient_address: string;
  recipient_name: null | string;
  response_id: string;
  revision_number: number;
  subject: string;
}

export class PostgresCaseResponseRepository
  implements CaseResponseRepository
{
  constructor(private readonly pool: Pool) {}

  async create(
    response: CaseResponse,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const item = response.snapshot();
    const revision = requiredRevision(item, 1);
    await withWorkspaceTransaction(
      this.pool,
      item.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO case_responses (
              id, workspace_id, case_id, response_type, status,
              current_revision_number, approved_revision_number,
              created_by_subject, approved_by_subject, approved_at,
              created_at, updated_at
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
            )
          `,
          responseValues(item),
        );
        await insertRevision(client, item.workspaceId, item.id, revision);
        await insertOutboxEvents(client, events);
      },
    );
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseResponseSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<ResponseRow>(
          `
            SELECT *
            FROM case_responses
            WHERE workspace_id = $1 AND case_id = $2
            ORDER BY updated_at DESC, id DESC
          `,
          [workspaceId, caseId],
        );
        return hydrateResponses(client, result.rows);
      },
    );
  }

  async findById(
    workspaceId: string,
    responseId: string,
  ): Promise<CaseResponseSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<ResponseRow>(
          `
            SELECT *
            FROM case_responses
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, responseId],
        );
        const hydrated = await hydrateResponses(client, result.rows);
        return hydrated[0] ?? null;
      },
    );
  }

  async save(
    response: CaseResponse,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const item = response.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      item.workspaceId,
      async (client) => {
        const current = await client.query<{
          current_revision_number: number;
          status: CaseResponseStatus;
        }>(
          `
            SELECT current_revision_number, status
            FROM case_responses
            WHERE workspace_id = $1 AND id = $2
            FOR UPDATE
          `,
          [item.workspaceId, item.id],
        );
        const stored = current.rows[0];
        if (!stored) {
          throw new Error("대응 문서 저장 대상을 찾을 수 없습니다.");
        }
        if (
          item.currentRevisionNumber ===
          stored.current_revision_number + 1
        ) {
          await insertRevision(
            client,
            item.workspaceId,
            item.id,
            requiredRevision(item, item.currentRevisionNumber),
          );
        } else if (
          item.currentRevisionNumber !== stored.current_revision_number
        ) {
          throw new Error("대응 문서 리비전 전이가 올바르지 않습니다.");
        }
        const result = await client.query(
          `
            UPDATE case_responses SET
              status = $3,
              current_revision_number = $4,
              approved_revision_number = $5,
              approved_by_subject = $6,
              approved_at = $7,
              updated_at = $8
            WHERE workspace_id = $1 AND id = $2
            RETURNING id
          `,
          [
            item.workspaceId,
            item.id,
            item.status,
            item.currentRevisionNumber,
            item.approvedRevisionNumber ?? null,
            item.approvedBySubject ?? null,
            item.approvedAt ?? null,
            item.updatedAt,
          ],
        );
        if (result.rowCount !== 1) {
          throw new Error("대응 문서 저장 대상을 찾을 수 없습니다.");
        }
        await insertOutboxEvents(client, events);
      },
    );
  }
}

function responseValues(item: CaseResponseSnapshot): unknown[] {
  return [
    item.id,
    item.workspaceId,
    item.caseId,
    item.responseType,
    item.status,
    item.currentRevisionNumber,
    item.approvedRevisionNumber ?? null,
    item.createdBySubject,
    item.approvedBySubject ?? null,
    item.approvedAt ?? null,
    item.createdAt,
    item.updatedAt,
  ];
}

async function insertRevision(
  client: PoolClient,
  workspaceId: string,
  responseId: string,
  revision: CaseResponseRevisionResponse,
): Promise<void> {
  await client.query(
    `
      INSERT INTO case_response_revisions (
        workspace_id, response_id, revision_number, channel,
        recipient_name, recipient_address, subject, body,
        created_by_subject, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `,
    [
      workspaceId,
      responseId,
      revision.revisionNumber,
      revision.channel,
      revision.recipientName ?? null,
      revision.recipientAddress,
      revision.subject,
      revision.body,
      revision.createdBySubject,
      revision.createdAt,
    ],
  );
}

async function hydrateResponses(
  client: PoolClient,
  rows: ResponseRow[],
): Promise<CaseResponseSnapshot[]> {
  if (rows.length === 0) {
    return [];
  }
  const revisions = await client.query<RevisionRow>(
    `
      SELECT
        response_id, revision_number, channel, recipient_name,
        recipient_address, subject, body, created_by_subject, created_at
      FROM case_response_revisions
      WHERE workspace_id = $1 AND response_id = ANY($2::text[])
      ORDER BY response_id ASC, revision_number ASC
    `,
    [rows[0]!.workspace_id, rows.map((row) => row.id)],
  );
  return rows.map((row) => ({
    caseId: row.case_id,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    currentRevisionNumber: row.current_revision_number,
    id: row.id,
    responseType: row.response_type,
    revisions: revisions.rows
      .filter((revision) => revision.response_id === row.id)
      .map(mapRevision),
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.approved_at
      ? { approvedAt: toIsoString(row.approved_at) }
      : {}),
    ...(row.approved_by_subject
      ? { approvedBySubject: row.approved_by_subject }
      : {}),
    ...(row.approved_revision_number !== null
      ? { approvedRevisionNumber: row.approved_revision_number }
      : {}),
  }));
}

function mapRevision(row: RevisionRow): CaseResponseRevisionResponse {
  return {
    body: row.body,
    channel: row.channel,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    recipientAddress: row.recipient_address,
    revisionNumber: row.revision_number,
    subject: row.subject,
    ...(row.recipient_name ? { recipientName: row.recipient_name } : {}),
  };
}

function requiredRevision(
  item: CaseResponseSnapshot,
  revisionNumber: number,
): CaseResponseRevisionResponse {
  const revision = item.revisions.find(
    (candidate) => candidate.revisionNumber === revisionNumber,
  );
  if (!revision) {
    throw new Error("대응 문서 리비전을 찾을 수 없습니다.");
  }
  return revision;
}
