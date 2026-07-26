import type {
  CaseTimelineEvent,
  CaseTimelineEventType,
  RightsCaseResponse,
  RightsCaseStatus,
} from "@artist-guild/contracts";
import type {
  CaseRepository,
  OutboxEvent,
  RightsCase,
} from "@artist-guild/domain";
import type {
  Pool,
  PoolClient,
  QueryResultRow,
} from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface CaseRow extends QueryResultRow {
  created_at: Date | string;
  detection_id: string;
  id: string;
  status: RightsCaseStatus;
  subject_url: string;
  title: string;
  updated_at: Date | string;
  work_id: string;
  workspace_id: string;
}

interface TimelineRow extends QueryResultRow {
  case_id: string;
  event_type: CaseTimelineEventType;
  from_status: null | RightsCaseStatus;
  id: string;
  note: null | string;
  occurred_at: Date | string;
  sequence_number: number;
  to_status: RightsCaseStatus;
}

export class PostgresCaseRepository implements CaseRepository {
  constructor(private readonly pool: Pool) {}

  async findAllByWorkspace(
    workspaceId: string,
  ): Promise<RightsCaseResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<CaseRow>(
          `
            SELECT
              id,
              workspace_id,
              work_id,
              detection_id,
              title,
              subject_url,
              status,
              created_at,
              updated_at
            FROM rights_cases
            WHERE workspace_id = $1
            ORDER BY updated_at DESC
          `,
          [workspaceId],
        );

        if (result.rows.length === 0) {
          return [];
        }

        const timelines = await this.findTimelines(
          client,
          workspaceId,
          result.rows.map((row) => row.id),
        );

        return result.rows.map((row) =>
          mapCase(row, timelines.get(row.id) ?? []),
        );
      },
    );
  }

  async findByDetectionId(
    workspaceId: string,
    detectionId: string,
  ): Promise<RightsCaseResponse | null> {
    return this.findOne(
      "workspace_id = $1 AND detection_id = $2",
      workspaceId,
      detectionId,
    );
  }

  async findById(
    workspaceId: string,
    caseId: string,
  ): Promise<RightsCaseResponse | null> {
    return this.findOne(
      "workspace_id = $1 AND id = $2",
      workspaceId,
      caseId,
    );
  }

  async save(
    rightsCase: RightsCase,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = rightsCase.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO rights_cases (
              id,
              workspace_id,
              work_id,
              detection_id,
              title,
              subject_url,
              status,
              created_at,
              updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (id) DO UPDATE SET
              status = EXCLUDED.status,
              updated_at = EXCLUDED.updated_at
            WHERE rights_cases.workspace_id = EXCLUDED.workspace_id
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.workId,
            snapshot.detectionId,
            snapshot.title,
            snapshot.subjectUrl,
            snapshot.status,
            snapshot.createdAt,
            snapshot.updatedAt,
          ],
        );

        for (const [index, event] of snapshot.timeline.entries()) {
          await insertTimelineEvent(
            client,
            snapshot.workspaceId,
            snapshot.id,
            event,
            index + 1,
          );
        }

        await insertOutboxEvents(client, events);
      },
    );
  }

  private async findOne(
    predicate: string,
    workspaceId: string,
    resourceId: string,
  ): Promise<RightsCaseResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<CaseRow>(
          `
            SELECT
              id,
              workspace_id,
              work_id,
              detection_id,
              title,
              subject_url,
              status,
              created_at,
              updated_at
            FROM rights_cases
            WHERE ${predicate}
          `,
          [workspaceId, resourceId],
        );
        const row = result.rows[0];

        if (!row) {
          return null;
        }

        const timelines = await this.findTimelines(
          client,
          workspaceId,
          [row.id],
        );
        return mapCase(row, timelines.get(row.id) ?? []);
      },
    );
  }

  private async findTimelines(
    client: PoolClient,
    workspaceId: string,
    caseIds: string[],
  ): Promise<Map<string, CaseTimelineEvent[]>> {
    const result = await client.query<TimelineRow>(
      `
        SELECT
          id,
          case_id,
          event_type,
          from_status,
          to_status,
          note,
          occurred_at,
          sequence_number
        FROM case_timeline_events
        WHERE workspace_id = $1 AND case_id = ANY($2::text[])
        ORDER BY case_id ASC, sequence_number ASC
      `,
      [workspaceId, caseIds],
    );
    const timelines = new Map<string, CaseTimelineEvent[]>();

    for (const row of result.rows) {
      const timeline = timelines.get(row.case_id) ?? [];
      timeline.push(mapTimelineEvent(row));
      timelines.set(row.case_id, timeline);
    }

    return timelines;
  }
}

async function insertTimelineEvent(
  client: PoolClient,
  workspaceId: string,
  caseId: string,
  event: CaseTimelineEvent,
  sequenceNumber: number,
): Promise<void> {
  await client.query(
    `
      INSERT INTO case_timeline_events (
        id,
        workspace_id,
        case_id,
        event_type,
        from_status,
        to_status,
        note,
        occurred_at,
        sequence_number
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (id) DO NOTHING
    `,
    [
      event.id,
      workspaceId,
      caseId,
      event.type,
      event.fromStatus ?? null,
      event.toStatus,
      event.note ?? null,
      event.at,
      sequenceNumber,
    ],
  );
}

function mapCase(
  row: CaseRow,
  timeline: CaseTimelineEvent[],
): RightsCaseResponse {
  return {
    createdAt: toIsoString(row.created_at),
    detectionId: row.detection_id,
    id: row.id,
    status: row.status,
    subjectUrl: row.subject_url,
    timeline,
    title: row.title,
    updatedAt: toIsoString(row.updated_at),
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };
}

function mapTimelineEvent(row: TimelineRow): CaseTimelineEvent {
  const event: CaseTimelineEvent = {
    at: toIsoString(row.occurred_at),
    id: row.id,
    toStatus: row.to_status,
    type: row.event_type,
  };

  if (row.from_status) {
    event.fromStatus = row.from_status;
  }

  if (row.note) {
    event.note = row.note;
  }

  return event;
}
