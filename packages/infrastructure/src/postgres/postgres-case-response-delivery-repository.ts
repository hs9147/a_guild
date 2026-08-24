import type {
  CaseResponseDeliveryResponse,
  CaseResponseDeliveryStatus,
  CaseResponseInboundResponse,
  CaseResponseRevisionResponse,
  CaseResponseType,
} from "@artist-guild/contracts";
import type {
  CaseResponseDelivery,
  CaseResponseDeliveryRepository,
  CaseResponseInboundOriginalMessage,
  OutboxEvent,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface DeliveryRow extends QueryResultRow {
  approved_at: Date | string;
  approved_by_subject: string;
  approved_revision: CaseResponseRevisionResponse;
  approved_revision_number: number;
  attempts: number;
  bounced_at: Date | string | null;
  case_id: string;
  created_at: Date | string;
  delivered_at: Date | string | null;
  failure_code: null | string;
  failure_message: null | string;
  id: string;
  idempotency_key: string;
  provider: string;
  provider_message_id: null | string;
  response_id: string;
  response_type: CaseResponseType;
  status: CaseResponseDeliveryStatus;
  submitted_at: Date | string | null;
  updated_at: Date | string;
  workspace_id: string;
}

interface InboundRow extends QueryResultRow {
  attachment_ids: string[];
  body: string;
  body_source: null | "empty" | "html_sanitized" | "text_plain";
  body_truncated: boolean;
  channel: CaseResponseInboundResponse["channel"];
  created_at: Date | string;
  delivery_id: string;
  id: string;
  idempotency_key: string;
  original_message_content_type: null | string;
  original_message_sha256: null | string;
  original_message_size_bytes: null | string;
  original_message_stored_at: Date | string | null;
  payload_sha256: null | string;
  provider: null | string;
  provider_event_id: null | string;
  received_at: Date | string;
  recorded_by_subject: string;
  sender_address: string;
  sender_name: null | string;
  source: "provider_webhook" | "user_recorded";
  subject: null | string;
  workspace_id: string;
}

interface InboundOriginalMessageRow extends QueryResultRow {
  inbound_response_id: string;
  object_key: string;
  sha256: string;
  size_bytes: string;
  stored_at: Date | string;
}

export class PostgresCaseResponseDeliveryRepository
  implements CaseResponseDeliveryRepository
{
  constructor(private readonly pool: Pool) {}

  async create(
    delivery: CaseResponseDelivery,
    events: readonly OutboxEvent[] = [],
  ): Promise<CaseResponseDeliveryResponse> {
    const item = delivery.snapshot();
    return withWorkspaceTransaction(this.pool, item.workspaceId, async (client) => {
      const inserted = await client.query<DeliveryRow>(
        `
          INSERT INTO case_response_deliveries (
            id, workspace_id, case_id, response_id, response_type,
            approved_revision_number, approved_revision,
            approved_by_subject, approved_at, idempotency_key, provider,
            provider_message_id, status, attempts, submitted_at,
            delivered_at, bounced_at, failure_code, failure_message,
            created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11,
            $12, $13, $14, $15, $16, $17, $18, $19, $20, $21
          )
          ON CONFLICT (workspace_id, response_id, idempotency_key) DO NOTHING
          RETURNING *
        `,
        deliveryValues(item),
      );
      if (inserted.rows[0]) {
        await insertOutboxEvents(client, events);
        return mapDelivery(inserted.rows[0]);
      }
      const existing = await client.query<DeliveryRow>(
        `
          SELECT *
          FROM case_response_deliveries
          WHERE workspace_id = $1 AND response_id = $2 AND idempotency_key = $3
        `,
        [item.workspaceId, item.responseId, item.idempotencyKey],
      );
      if (!existing.rows[0]) {
        throw new Error("대응 발송 멱등 레코드를 찾을 수 없습니다.");
      }
      return mapDelivery(existing.rows[0]);
    });
  }

  findAllByResponse(workspaceId: string, responseId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeliveryRow>(
        `
          SELECT *
          FROM case_response_deliveries
          WHERE workspace_id = $1 AND response_id = $2
          ORDER BY created_at DESC, id DESC
        `,
        [workspaceId, responseId],
      );
      return result.rows.map(mapDelivery);
    });
  }

  findById(workspaceId: string, deliveryId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeliveryRow>(
        `
          SELECT *
          FROM case_response_deliveries
          WHERE workspace_id = $1 AND id = $2
        `,
        [workspaceId, deliveryId],
      );
      return result.rows[0] ? mapDelivery(result.rows[0]) : null;
    });
  }

  findByIdempotencyKey(
    workspaceId: string,
    responseId: string,
    key: string,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<DeliveryRow>(
        `
          SELECT *
          FROM case_response_deliveries
          WHERE workspace_id = $1 AND response_id = $2 AND idempotency_key = $3
        `,
        [workspaceId, responseId, key],
      );
      return result.rows[0] ? mapDelivery(result.rows[0]) : null;
    });
  }

  findInboundByIdempotencyKey(
    workspaceId: string,
    deliveryId: string,
    key: string,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<InboundRow>(
        `
          SELECT *
          FROM case_response_inbound_responses
          WHERE workspace_id = $1 AND delivery_id = $2 AND idempotency_key = $3
        `,
        [workspaceId, deliveryId, key],
      );
      return result.rows[0] ? mapInbound(result.rows[0]) : null;
    });
  }

  findInboundByProviderEvent(
    workspaceId: string,
    provider: string,
    eventId: string,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<InboundRow>(
        `
          SELECT *
          FROM case_response_inbound_responses
          WHERE workspace_id = $1 AND provider = $2 AND provider_event_id = $3
        `,
        [workspaceId, provider, eventId],
      );
      return result.rows[0] ? mapInbound(result.rows[0]) : null;
    });
  }

  findInboundOriginalMessage(
    workspaceId: string,
    inboundResponseId: string,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<InboundOriginalMessageRow>(
        `
          SELECT id AS inbound_response_id,
                 original_message_object_key AS object_key,
                 original_message_sha256 AS sha256,
                 original_message_size_bytes AS size_bytes,
                 original_message_stored_at AS stored_at
          FROM case_response_inbound_responses
          WHERE workspace_id = $1 AND id = $2
            AND source = 'provider_webhook'
        `,
        [workspaceId, inboundResponseId],
      );
      const row = result.rows[0];
      if (!row) return null;
      const message: CaseResponseInboundOriginalMessage = {
        contentType: "message/rfc822",
        inboundResponseId: row.inbound_response_id,
        objectKey: row.object_key,
        sha256: row.sha256,
        sizeBytes: Number(row.size_bytes),
        storedAt: toIsoString(row.stored_at),
      };
      return message;
    });
  }

  hasProviderEvent(
    workspaceId: string,
    deliveryId: string,
    eventId: string,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query(
        `
          SELECT 1
          FROM case_response_delivery_provider_events
          WHERE workspace_id = $1 AND delivery_id = $2 AND provider_event_id = $3
        `,
        [workspaceId, deliveryId, eventId],
      );
      return result.rowCount === 1;
    });
  }

  listInbound(workspaceId: string, deliveryId: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<InboundRow>(
        `
          SELECT *
          FROM case_response_inbound_responses
          WHERE workspace_id = $1 AND delivery_id = $2
          ORDER BY received_at ASC, id ASC
        `,
        [workspaceId, deliveryId],
      );
      return result.rows.map(mapInbound);
    });
  }

  async recordInbound(
    response: CaseResponseInboundResponse,
    event: OutboxEvent,
  ): Promise<void> {
    await withWorkspaceTransaction(
      this.pool,
      response.workspaceId,
      async (client) => {
        const inserted = await client.query(
          `
            INSERT INTO case_response_inbound_responses (
              id, workspace_id, delivery_id, idempotency_key, channel,
              sender_name, sender_address, subject, body, received_at,
              recorded_by_subject, created_at, source, attachment_ids
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
              $13, $14::jsonb
            )
            ON CONFLICT (workspace_id, delivery_id, idempotency_key) DO NOTHING
            RETURNING id
          `,
          [
            response.id,
            response.workspaceId,
            response.deliveryId,
            response.idempotencyKey,
            response.channel,
            response.senderName ?? null,
            response.senderAddress,
            response.subject ?? null,
            response.body,
            response.receivedAt,
            response.recordedBySubject,
            response.createdAt,
            response.source,
            JSON.stringify(response.attachmentIds),
          ],
        );
        if (inserted.rowCount === 1) await insertOutboxEvents(client, [event]);
      },
    );
  }

  async recordProviderInbound(
    response: CaseResponseInboundResponse,
    originalMessageObjectKey: string,
    event: OutboxEvent,
  ): Promise<boolean> {
    const proof = response.providerProof;
    if (response.source !== "provider_webhook" || !proof) {
      throw new Error("공급자 수신 응답 증명이 필요합니다.");
    }
    return withWorkspaceTransaction(
      this.pool,
      response.workspaceId,
      async (client) => {
        const inserted = await client.query(
          `
            INSERT INTO case_response_inbound_responses (
              id, workspace_id, delivery_id, idempotency_key, channel,
              sender_name, sender_address, subject, body, received_at,
              recorded_by_subject, created_at, source, attachment_ids,
              provider, provider_event_id, payload_sha256,
              original_message_sha256, original_message_size_bytes,
              original_message_content_type, original_message_object_key,
              original_message_stored_at, body_source, body_truncated
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
              $13, $14::jsonb, $15, $16, $17, $18, $19, $20, $21,
              $22, $23, $24
            )
            ON CONFLICT (workspace_id, provider, provider_event_id)
              WHERE source = 'provider_webhook'
              DO NOTHING
            RETURNING id
          `,
          [
            response.id,
            response.workspaceId,
            response.deliveryId,
            response.idempotencyKey,
            response.channel,
            response.senderName ?? null,
            response.senderAddress,
            response.subject ?? null,
            response.body,
            response.receivedAt,
            response.recordedBySubject,
            response.createdAt,
            response.source,
            JSON.stringify(response.attachmentIds),
            proof.provider,
            proof.eventId,
            proof.payloadSha256,
            proof.originalMessageSha256,
            proof.originalMessageSizeBytes,
            proof.originalMessageContentType,
            originalMessageObjectKey,
            proof.originalMessageStoredAt,
            proof.bodySource,
            proof.bodyTruncated,
          ],
        );
        if (inserted.rowCount !== 1) return false;
        await insertOutboxEvents(client, [event]);
        return true;
      },
    );
  }

  async save(
    delivery: CaseResponseDelivery,
    events: readonly OutboxEvent[] = [],
    providerEventId?: string,
    providerPayloadSha256?: string,
  ): Promise<void> {
    const item = delivery.snapshot();
    await withWorkspaceTransaction(this.pool, item.workspaceId, async (client) => {
      await lockDelivery(client, item.workspaceId, item.id);
      if (providerEventId) {
        const inserted = await client.query(
          `
            INSERT INTO case_response_delivery_provider_events (
              workspace_id, delivery_id, provider_event_id, status, occurred_at,
              payload_sha256, provider
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (workspace_id, delivery_id, provider_event_id) DO NOTHING
            RETURNING provider_event_id
          `,
          [item.workspaceId, item.id, providerEventId, item.status, item.updatedAt, providerPayloadSha256 ?? null, item.provider],
        );
        if (inserted.rowCount === 0) return;
      }
      const updated = await client.query(
        `
          UPDATE case_response_deliveries SET
            provider_message_id = $3,
            status = $4,
            attempts = $5,
            submitted_at = $6,
            delivered_at = $7,
            bounced_at = $8,
            failure_code = $9,
            failure_message = $10,
            updated_at = $11
          WHERE workspace_id = $1 AND id = $2
          RETURNING id
        `,
        [
          item.workspaceId,
          item.id,
          item.providerMessageId ?? null,
          item.status,
          item.attempts,
          item.submittedAt ?? null,
          item.deliveredAt ?? null,
          item.bouncedAt ?? null,
          item.failureCode ?? null,
          item.failureMessage ?? null,
          item.updatedAt,
        ],
      );
      if (updated.rowCount !== 1) {
        throw new Error("대응 발송 저장 대상을 찾을 수 없습니다.");
      }
      await insertOutboxEvents(client, events);
    });
  }
}

async function lockDelivery(
  client: PoolClient,
  workspaceId: string,
  deliveryId: string,
) {
  const result = await client.query(
    `
      SELECT id
      FROM case_response_deliveries
      WHERE workspace_id = $1 AND id = $2
      FOR UPDATE
    `,
    [workspaceId, deliveryId],
  );
  if (result.rowCount !== 1) {
    throw new Error("대응 발송 저장 대상을 찾을 수 없습니다.");
  }
}

function deliveryValues(item: CaseResponseDeliveryResponse): unknown[] {
  return [
    item.id,
    item.workspaceId,
    item.caseId,
    item.responseId,
    item.responseType,
    item.approvedRevisionNumber,
    JSON.stringify(item.approvedRevision),
    item.approvedBySubject,
    item.approvedAt,
    item.idempotencyKey,
    item.provider,
    item.providerMessageId ?? null,
    item.status,
    item.attempts,
    item.submittedAt ?? null,
    item.deliveredAt ?? null,
    item.bouncedAt ?? null,
    item.failureCode ?? null,
    item.failureMessage ?? null,
    item.createdAt,
    item.updatedAt,
  ];
}

function mapDelivery(row: DeliveryRow): CaseResponseDeliveryResponse {
  const item: CaseResponseDeliveryResponse = {
    approvedAt: toIsoString(row.approved_at),
    approvedBySubject: row.approved_by_subject,
    approvedRevision: structuredClone(row.approved_revision),
    approvedRevisionNumber: row.approved_revision_number,
    attempts: row.attempts,
    caseId: row.case_id,
    createdAt: toIsoString(row.created_at),
    id: row.id,
    idempotencyKey: row.idempotency_key,
    provider: row.provider,
    responseId: row.response_id,
    responseType: row.response_type,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
  };
  if (row.provider_message_id) item.providerMessageId = row.provider_message_id;
  if (row.submitted_at) item.submittedAt = toIsoString(row.submitted_at);
  if (row.delivered_at) item.deliveredAt = toIsoString(row.delivered_at);
  if (row.bounced_at) item.bouncedAt = toIsoString(row.bounced_at);
  if (row.failure_code) item.failureCode = row.failure_code;
  if (row.failure_message) item.failureMessage = row.failure_message;
  return item;
}

function mapInbound(row: InboundRow): CaseResponseInboundResponse {
  const item: CaseResponseInboundResponse = {
    attachmentIds: structuredClone(row.attachment_ids ?? []),
    body: row.body,
    channel: row.channel,
    createdAt: toIsoString(row.created_at),
    deliveryId: row.delivery_id,
    id: row.id,
    idempotencyKey: row.idempotency_key,
    receivedAt: toIsoString(row.received_at),
    recordedBySubject: row.recorded_by_subject,
    senderAddress: row.sender_address,
    source: row.source,
    workspaceId: row.workspace_id,
  };
  if (row.sender_name) item.senderName = row.sender_name;
  if (row.subject) item.subject = row.subject;
  if (
    row.source === "provider_webhook" &&
    row.provider &&
    row.provider_event_id &&
    row.payload_sha256 &&
    row.original_message_sha256 &&
    row.original_message_size_bytes !== null &&
    row.original_message_content_type === "message/rfc822" &&
    row.original_message_stored_at &&
    row.body_source
  ) {
    item.providerProof = {
      bodySource: row.body_source,
      bodyTruncated: row.body_truncated,
      eventId: row.provider_event_id,
      originalMessageContentType: "message/rfc822",
      originalMessageSha256: row.original_message_sha256,
      originalMessageSizeBytes: Number(row.original_message_size_bytes),
      originalMessageStoredAt: toIsoString(row.original_message_stored_at),
      payloadSha256: row.payload_sha256,
      provider: row.provider,
    };
  }
  return item;
}
