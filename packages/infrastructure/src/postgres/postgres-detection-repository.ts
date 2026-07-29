import type {
  DetectionMatchType,
  DetectionResponse,
  DetectionReviewStatus,
} from "@artist-guild/contracts";
import {
  detectionDedupeKey,
  type Detection,
  type DetectionRepository,
  type OutboxEvent,
} from "@artist-guild/domain";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface DetectionRow extends QueryResultRow {
  created_at: Date | string;
  detected_at: Date | string;
  domain: string;
  fingerprint: null | string;
  first_seen_at: Date | string;
  id: string;
  image_url: null | string;
  last_seen_at: Date | string;
  match_type: DetectionMatchType;
  occurrence_count: number;
  provider: string;
  provider_result_id: null | string;
  provider_score: null | number;
  review_note: null | string;
  review_status: DetectionReviewStatus;
  reviewed_at: Date | null | string;
  source_url: string;
  updated_at: Date | string;
  work_id: string;
  workspace_id: string;
}

const DETECTION_COLUMNS = `
  id,
  workspace_id,
  work_id,
  provider,
  provider_result_id,
  provider_score,
  source_url,
  image_url,
  domain,
  fingerprint,
  match_type,
  review_status,
  review_note,
  reviewed_at,
  detected_at,
  first_seen_at,
  last_seen_at,
  occurrence_count,
  created_at,
  updated_at
`;

export class PostgresDetectionRepository implements DetectionRepository {
  constructor(private readonly pool: Pool) {}

  async authorizeIfPending(
    workspaceId: string,
    detectionId: string,
    note: string,
    reviewedAt: string,
    event: OutboxEvent,
  ): Promise<DetectionResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<DetectionRow>(
          `
            UPDATE detections
            SET
              review_status = 'authorized',
              review_note = $3,
              reviewed_at = $4,
              updated_at = $4
            WHERE workspace_id = $1
              AND id = $2
              AND review_status = 'pending'
            RETURNING ${DETECTION_COLUMNS}
          `,
          [workspaceId, detectionId, note, reviewedAt],
        );
        const row = result.rows[0];

        if (!row) {
          return null;
        }

        await insertOutboxEvents(client, [event]);
        return mapDetection(row);
      },
    );
  }

  async findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<DetectionResponse[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = workId
          ? await client.query<DetectionRow>(
              `
                SELECT ${DETECTION_COLUMNS}
                FROM detections
                WHERE workspace_id = $1 AND work_id = $2
                ORDER BY last_seen_at DESC
              `,
              [workspaceId, workId],
            )
          : await client.query<DetectionRow>(
              `
                SELECT ${DETECTION_COLUMNS}
                FROM detections
                WHERE workspace_id = $1
                ORDER BY last_seen_at DESC
              `,
              [workspaceId],
            );

        return result.rows.map(mapDetection);
      },
    );
  }

  async findByDedupeKey(
    workspaceId: string,
    dedupeKey: string,
  ): Promise<DetectionResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<DetectionRow>(
          `
            SELECT ${DETECTION_COLUMNS}
            FROM detections
            WHERE workspace_id = $1 AND dedupe_key = $2
          `,
          [workspaceId, dedupeKey],
        );
        const row = result.rows[0];

        return row ? mapDetection(row) : null;
      },
    );
  }

  async findById(
    workspaceId: string,
    detectionId: string,
  ): Promise<DetectionResponse | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<DetectionRow>(
          `
            SELECT ${DETECTION_COLUMNS}
            FROM detections
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, detectionId],
        );
        const row = result.rows[0];

        return row ? mapDetection(row) : null;
      },
    );
  }

  async save(
    detection: Detection,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = detection.snapshot();
    const dedupeKey = detectionDedupeKey(
      snapshot.provider,
      snapshot.workId,
      snapshot.sourceUrl,
    );
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO detections (
              id,
              workspace_id,
              work_id,
              dedupe_key,
              provider,
              provider_result_id,
              provider_score,
              source_url,
              image_url,
              domain,
              fingerprint,
              match_type,
              review_status,
              review_note,
              reviewed_at,
              detected_at,
              first_seen_at,
              last_seen_at,
              occurrence_count,
              created_at,
              updated_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
              $12, $13, $14, $15, $16, $17, $18, $19, $20, $21
            )
            ON CONFLICT (id) DO UPDATE SET
              provider_result_id = EXCLUDED.provider_result_id,
              provider_score = EXCLUDED.provider_score,
              image_url = EXCLUDED.image_url,
              fingerprint = EXCLUDED.fingerprint,
              match_type = EXCLUDED.match_type,
              review_status = EXCLUDED.review_status,
              review_note = EXCLUDED.review_note,
              reviewed_at = EXCLUDED.reviewed_at,
              last_seen_at = EXCLUDED.last_seen_at,
              occurrence_count = EXCLUDED.occurrence_count,
              updated_at = EXCLUDED.updated_at
            WHERE detections.workspace_id = EXCLUDED.workspace_id
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.workId,
            dedupeKey,
            snapshot.provider,
            snapshot.providerResultId ?? null,
            snapshot.providerScore ?? null,
            snapshot.sourceUrl,
            snapshot.imageUrl ?? null,
            snapshot.domain,
            snapshot.fingerprint ?? null,
            snapshot.matchType,
            snapshot.reviewStatus,
            snapshot.reviewNote ?? null,
            snapshot.reviewedAt ?? null,
            snapshot.detectedAt,
            snapshot.firstSeenAt,
            snapshot.lastSeenAt,
            snapshot.occurrenceCount,
            snapshot.createdAt,
            snapshot.updatedAt,
          ],
        );
        await insertOutboxEvents(client, events);
      },
    );
  }
}

function mapDetection(row: DetectionRow): DetectionResponse {
  const detection: DetectionResponse = {
    createdAt: toIsoString(row.created_at),
    detectedAt: toIsoString(row.detected_at),
    domain: row.domain,
    firstSeenAt: toIsoString(row.first_seen_at),
    id: row.id,
    lastSeenAt: toIsoString(row.last_seen_at),
    matchType: row.match_type,
    occurrenceCount: row.occurrence_count,
    provider: row.provider,
    reviewStatus: row.review_status,
    sourceUrl: row.source_url,
    updatedAt: toIsoString(row.updated_at),
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };

  assignIfPresent(detection, "fingerprint", row.fingerprint);
  assignIfPresent(detection, "imageUrl", row.image_url);
  assignIfPresent(detection, "providerResultId", row.provider_result_id);
  assignIfPresent(detection, "reviewNote", row.review_note);

  if (row.provider_score !== null) {
    detection.providerScore = row.provider_score;
  }

  if (row.reviewed_at) {
    detection.reviewedAt = toIsoString(row.reviewed_at);
  }

  return detection;
}

function assignIfPresent<
  TKey extends
    | "fingerprint"
    | "imageUrl"
    | "providerResultId"
    | "reviewNote",
>(
  detection: DetectionResponse,
  key: TKey,
  value: null | string,
): void {
  if (value) {
    detection[key] = value;
  }
}
