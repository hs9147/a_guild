import type {
  NotificationDeliveryChannel,
  NotificationDeliveryResponse,
  NotificationDeliveryStatus,
  NotificationResponse,
  NotificationType,
} from "@artist-guild/contracts";
import type {
  ClaimNotificationEmailDeliveriesInput,
  ClaimedNotificationEmailDelivery,
  CompleteNotificationEmailDeliveryInput,
  FailNotificationEmailDeliveryInput,
  FindDueLicenseExpirationsInput,
  LicenseExpirationNotificationCandidate,
  Notification,
  NotificationPreferenceSnapshot,
  NotificationRepository,
  OutboxEvent,
} from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface WorkspaceRow extends QueryResultRow {
  id: string;
}

interface PreferenceRow extends QueryResultRow {
  created_at: Date | string;
  detection_created_email: boolean;
  detection_created_in_app: boolean;
  email: null | string;
  license_expiry_email: boolean;
  license_expiry_in_app: boolean;
  license_expiry_lead_days: number;
  subject: string;
  updated_at: Date | string;
  workspace_id: string;
}

interface NotificationRow extends QueryResultRow {
  body: string;
  created_at: Date | string;
  dedupe_key: string;
  detection_id: null | string;
  id: string;
  license_id: null | string;
  occurred_at: Date | string;
  read_at: Date | null | string;
  recipient_subject: string;
  title: string;
  type: NotificationType;
  valid_until: Date | null | string;
  work_id: null | string;
  workspace_id: string;
}

interface DeliveryRow extends QueryResultRow {
  attempts: number;
  channel: NotificationDeliveryChannel;
  created_at: Date | string;
  id: string;
  last_error: null | string;
  notification_id: string;
  provider: null | string;
  provider_message_id: null | string;
  recipient_address: null | string;
  sent_at: Date | null | string;
  status: NotificationDeliveryStatus;
  updated_at: Date | string;
  workspace_id: string;
}

interface CandidateRow extends QueryResultRow {
  buyer_name: string;
  detection_created_email: boolean;
  detection_created_in_app: boolean;
  email: null | string;
  license_expiry_email: boolean;
  license_expiry_in_app: boolean;
  license_expiry_lead_days: number;
  license_id: string;
  license_revision_number: number;
  recipient_subject: string;
  valid_until: Date | string;
  work_title: string;
  workspace_id: string;
}

export class PostgresNotificationRepository
  implements NotificationRepository
{
  constructor(private readonly pool: Pool) {}

  getPreference(workspaceId: string, subject: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<PreferenceRow>(
        `SELECT * FROM notification_preferences
         WHERE workspace_id = $1 AND subject = $2`,
        [workspaceId, subject],
      );
      return result.rows[0] ? mapPreference(result.rows[0]) : null;
    });
  }

  async savePreference(
    preference: NotificationPreferenceSnapshot,
  ): Promise<void> {
    await withWorkspaceTransaction(
      this.pool,
      preference.workspaceId,
      async (client) => {
        await client.query(
          `INSERT INTO notification_preferences (
             workspace_id, subject, email, detection_created_in_app,
             detection_created_email, license_expiry_in_app,
             license_expiry_email, license_expiry_lead_days,
             created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (workspace_id, subject) DO UPDATE SET
             email = EXCLUDED.email,
             detection_created_in_app = EXCLUDED.detection_created_in_app,
             detection_created_email = EXCLUDED.detection_created_email,
             license_expiry_in_app = EXCLUDED.license_expiry_in_app,
             license_expiry_email = EXCLUDED.license_expiry_email,
             license_expiry_lead_days = EXCLUDED.license_expiry_lead_days,
             updated_at = EXCLUDED.updated_at`,
          [
            preference.workspaceId,
            preference.subject,
            preference.email ?? null,
            preference.detectionCreatedInApp,
            preference.detectionCreatedEmail,
            preference.licenseExpiryInApp,
            preference.licenseExpiryEmail,
            preference.licenseExpiryLeadDays,
            preference.createdAt,
            preference.updatedAt,
          ],
        );
      },
    );
  }

  async create(
    notification: Notification,
    events: readonly OutboxEvent[] = [],
  ): Promise<{ created: boolean; item: NotificationResponse }> {
    const item = notification.snapshot();
    return withWorkspaceTransaction(this.pool, item.workspaceId, async (client) => {
      const inserted = await client.query<NotificationRow>(
        `INSERT INTO notifications (
           id, workspace_id, recipient_subject, type, license_id,
           detection_id, work_id, title, body, dedupe_key, valid_until,
           occurred_at, read_at, created_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12, $13, $14
         )
         ON CONFLICT (workspace_id, dedupe_key) DO NOTHING
         RETURNING *`,
        notificationValues(item),
      );
      const row = inserted.rows[0];
      if (row) {
        for (const delivery of item.deliveries) {
          await insertDelivery(client, delivery);
        }
        await insertOutboxEvents(client, events);
        return { created: true, item };
      }
      const existing = await client.query<NotificationRow>(
        `SELECT * FROM notifications
         WHERE workspace_id = $1 AND dedupe_key = $2`,
        [item.workspaceId, item.dedupeKey],
      );
      const hydrated = await hydrate(client, existing.rows);
      if (!hydrated[0]) {
        throw new Error("알림 멱등 레코드를 찾을 수 없습니다.");
      }
      return { created: false, item: hydrated[0] };
    });
  }

  async save(
    notification: Notification,
    events: readonly OutboxEvent[] = [],
  ): Promise<NotificationResponse> {
    const item = notification.snapshot();
    return withWorkspaceTransaction(this.pool, item.workspaceId, async (client) => {
      const current = await client.query<NotificationRow>(
        `SELECT * FROM notifications
         WHERE workspace_id = $1 AND id = $2
         FOR UPDATE`,
        [item.workspaceId, item.id],
      );
      const stored = current.rows[0];
      if (!stored) {
        throw new Error("알림 저장 대상을 찾을 수 없습니다.");
      }
      let row = stored;
      if (!stored.read_at) {
        const updated = await client.query<NotificationRow>(
          `UPDATE notifications SET read_at = $3
           WHERE workspace_id = $1 AND id = $2
           RETURNING *`,
          [item.workspaceId, item.id, item.readAt ?? null],
        );
        if (!updated.rows[0]) {
          throw new Error("알림 읽음 전이를 저장할 수 없습니다.");
        }
        row = updated.rows[0];
        await insertOutboxEvents(client, events);
      }
      const hydrated = await hydrate(client, [row]);
      if (!hydrated[0]) throw new Error("저장된 알림을 복원할 수 없습니다.");
      return hydrated[0];
    });
  }

  findAllForRecipient(
    workspaceId: string,
    recipientSubject: string,
    limit: number,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<NotificationRow>(
        `SELECT * FROM notifications
         WHERE workspace_id = $1 AND recipient_subject = $2
         ORDER BY occurred_at DESC, id DESC
         LIMIT $3`,
        [workspaceId, recipientSubject, limit],
      );
      return hydrate(client, result.rows);
    });
  }

  findByIdForRecipient(
    workspaceId: string,
    notificationId: string,
    recipientSubject: string,
  ) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<NotificationRow>(
        `SELECT * FROM notifications
         WHERE workspace_id = $1 AND id = $2 AND recipient_subject = $3`,
        [workspaceId, notificationId, recipientSubject],
      );
      const items = await hydrate(client, result.rows);
      return items[0] ?? null;
    });
  }

  async findDueLicenseExpirations(
    input: FindDueLicenseExpirationsInput,
  ): Promise<LicenseExpirationNotificationCandidate[]> {
    const workspaces = await this.pool.query<WorkspaceRow>(
      `SELECT id FROM workspaces WHERE status = 'active' ORDER BY id`,
    );
    const candidates: LicenseExpirationNotificationCandidate[] = [];
    for (const workspace of workspaces.rows) {
      const remaining = input.limit - candidates.length;
      if (remaining <= 0) break;
      const result = await withWorkspaceTransaction(
        this.pool,
        workspace.id,
        (client) =>
          client.query<CandidateRow>(
            `SELECT
               license.workspace_id,
               license.id AS license_id,
               license.revision_number AS license_revision_number,
               work.created_by_subject AS recipient_subject,
               license.buyer_name,
               license.valid_until,
               work.title AS work_title,
               COALESCE(preference.license_expiry_in_app, true)
                 AS license_expiry_in_app,
               COALESCE(preference.license_expiry_email, false)
                 AS license_expiry_email,
               COALESCE(preference.license_expiry_lead_days, 14)
                 AS license_expiry_lead_days,
               COALESCE(preference.detection_created_in_app, true)
                 AS detection_created_in_app,
               COALESCE(preference.detection_created_email, false)
                 AS detection_created_email,
               preference.email
             FROM licenses AS license
             INNER JOIN works AS work
               ON work.workspace_id = license.workspace_id
              AND work.id = license.work_id
             INNER JOIN workspace_memberships AS membership
               ON membership.workspace_id = license.workspace_id
              AND membership.subject = work.created_by_subject
             LEFT JOIN notification_preferences AS preference
               ON preference.workspace_id = license.workspace_id
              AND preference.subject = work.created_by_subject
             WHERE license.workspace_id = $1
               AND license.status = 'accepted'
               AND license.valid_until > $2::timestamptz
               AND license.valid_until <= $2::timestamptz + make_interval(
                 days => COALESCE(preference.license_expiry_lead_days, 14)
               )
               AND (
                 COALESCE(preference.license_expiry_in_app, true) OR
                 COALESCE(preference.license_expiry_email, false)
               )
               AND NOT EXISTS (
                 SELECT 1 FROM notifications AS notification
                 WHERE notification.workspace_id = license.workspace_id
                   AND notification.license_id = license.id
                   AND notification.type = 'license_expiring'
                   AND notification.valid_until = license.valid_until
               )
             ORDER BY license.valid_until, license.id
             LIMIT $3`,
            [workspace.id, input.at, remaining],
          ),
      );
      candidates.push(...result.rows.map(mapCandidate));
    }
    return candidates;
  }

  async claimEmailDeliveries(
    input: ClaimNotificationEmailDeliveriesInput,
  ): Promise<ClaimedNotificationEmailDelivery[]> {
    const workspaces = await this.pool.query<WorkspaceRow>(
      `SELECT id FROM workspaces WHERE status = 'active' ORDER BY id`,
    );
    const claimed: ClaimedNotificationEmailDelivery[] = [];
    for (const workspace of workspaces.rows) {
      const remaining = input.limit - claimed.length;
      if (remaining <= 0) break;
      const items = await withWorkspaceTransaction(
        this.pool,
        workspace.id,
        async (client) => {
          const result = await client.query<DeliveryRow>(
            `WITH candidates AS (
               SELECT id
               FROM notification_deliveries
               WHERE workspace_id = $1
                 AND channel = 'email'
                 AND status IN ('pending', 'failed')
                 AND attempts < $2
                 AND available_at <= $3
                 AND (claimed_until IS NULL OR claimed_until <= $3)
               ORDER BY available_at, created_at, id
               FOR UPDATE SKIP LOCKED
               LIMIT $4
             )
             UPDATE notification_deliveries AS delivery SET
               attempts = delivery.attempts + 1,
               claimed_by = $5,
               claimed_until = $6,
               status = 'pending',
               updated_at = $3
             FROM candidates
             WHERE delivery.id = candidates.id
             RETURNING delivery.*`,
            [
              workspace.id,
              input.maxAttempts,
              input.now,
              remaining,
              input.workerId,
              input.claimedUntil,
            ],
          );
          if (result.rows.length === 0) return [];
          const notifications = await client.query<NotificationRow>(
            `SELECT * FROM notifications
             WHERE workspace_id = $1 AND id = ANY($2::text[])`,
            [workspace.id, result.rows.map((row) => row.notification_id)],
          );
          const hydrated = await hydrate(client, notifications.rows);
          const byId = new Map(hydrated.map((item) => [item.id, item]));
          return result.rows.map((delivery) => {
            const notification = byId.get(delivery.notification_id);
            if (!notification) {
              throw new Error("claim한 알림 이메일의 알림을 찾을 수 없습니다.");
            }
            return { delivery: mapDelivery(delivery), notification };
          });
        },
      );
      claimed.push(...items);
    }
    return claimed;
  }

  async completeEmailDelivery(
    input: CompleteNotificationEmailDeliveryInput,
    event: OutboxEvent,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const result = await client.query(
        `UPDATE notification_deliveries SET
           provider = $4, provider_message_id = $5, status = 'sent',
           sent_at = $6, last_error = NULL,
           claimed_by = NULL, claimed_until = NULL, updated_at = $6
         WHERE workspace_id = $1 AND id = $2 AND claimed_by = $3
           AND channel = 'email' AND status = 'pending'
         RETURNING id`,
        [
          input.workspaceId,
          input.deliveryId,
          input.workerId,
          input.provider,
          input.providerMessageId,
          input.sentAt,
        ],
      );
      if (result.rowCount !== 1) {
        throw new Error("알림 이메일 발송 claim을 완료할 수 없습니다.");
      }
      await insertOutboxEvents(client, [event]);
    });
  }

  async failEmailDelivery(
    input: FailNotificationEmailDeliveryInput,
    event: OutboxEvent,
  ): Promise<void> {
    await withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      const result = await client.query(
        `UPDATE notification_deliveries SET
           status = 'failed', last_error = $4, available_at = $5,
           claimed_by = NULL, claimed_until = NULL, updated_at = $6
         WHERE workspace_id = $1 AND id = $2 AND claimed_by = $3
           AND channel = 'email' AND status = 'pending'
         RETURNING id`,
        [
          input.workspaceId,
          input.deliveryId,
          input.workerId,
          input.error,
          input.availableAt,
          input.failedAt,
        ],
      );
      if (result.rowCount !== 1) {
        throw new Error("알림 이메일 발송 claim을 실패 처리할 수 없습니다.");
      }
      await insertOutboxEvents(client, [event]);
    });
  }
}

function notificationValues(item: NotificationResponse): unknown[] {
  return [
    item.id,
    item.workspaceId,
    item.recipientSubject,
    item.type,
    item.licenseId ?? null,
    item.detectionId ?? null,
    item.workId ?? null,
    item.title,
    item.body,
    item.dedupeKey,
    item.validUntil ?? null,
    item.occurredAt,
    item.readAt ?? null,
    item.createdAt,
  ];
}

async function insertDelivery(
  client: PoolClient,
  item: NotificationDeliveryResponse,
): Promise<void> {
  await client.query(
    `INSERT INTO notification_deliveries (
       id, workspace_id, notification_id, channel, recipient_address,
       provider, provider_message_id, status, attempts, available_at,
       claimed_by, claimed_until, sent_at, last_error, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
       NULL, NULL, $11, $12, $13, $14
     )`,
    [
      item.id,
      item.workspaceId,
      item.notificationId,
      item.channel,
      item.recipientAddress ?? null,
      item.provider ?? null,
      item.providerMessageId ?? null,
      item.status,
      item.attempts,
      item.createdAt,
      item.sentAt ?? null,
      item.lastError ?? null,
      item.createdAt,
      item.updatedAt,
    ],
  );
}

async function hydrate(
  client: PoolClient,
  rows: NotificationRow[],
): Promise<NotificationResponse[]> {
  if (rows.length === 0) return [];
  const result = await client.query<DeliveryRow>(
    `SELECT * FROM notification_deliveries
     WHERE workspace_id = $1 AND notification_id = ANY($2::text[])
     ORDER BY notification_id, channel`,
    [rows[0]!.workspace_id, rows.map((row) => row.id)],
  );
  const deliveries = new Map<string, NotificationDeliveryResponse[]>();
  for (const row of result.rows) {
    const values = deliveries.get(row.notification_id) ?? [];
    values.push(mapDelivery(row));
    deliveries.set(row.notification_id, values);
  }
  return rows.map((row) => mapNotification(row, deliveries.get(row.id) ?? []));
}

function mapPreference(row: PreferenceRow): NotificationPreferenceSnapshot {
  return {
    createdAt: toIsoString(row.created_at),
    detectionCreatedEmail: row.detection_created_email,
    detectionCreatedInApp: row.detection_created_in_app,
    licenseExpiryEmail: row.license_expiry_email,
    licenseExpiryInApp: row.license_expiry_in_app,
    licenseExpiryLeadDays: row.license_expiry_lead_days,
    subject: row.subject,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.email ? { email: row.email } : {}),
  };
}

function mapCandidate(row: CandidateRow): LicenseExpirationNotificationCandidate {
  return {
    buyerName: row.buyer_name,
    licenseId: row.license_id,
    licenseRevisionNumber: row.license_revision_number,
    preference: {
      detectionCreatedEmail: row.detection_created_email,
      detectionCreatedInApp: row.detection_created_in_app,
      licenseExpiryEmail: row.license_expiry_email,
      licenseExpiryInApp: row.license_expiry_in_app,
      licenseExpiryLeadDays: row.license_expiry_lead_days,
      subject: row.recipient_subject,
      workspaceId: row.workspace_id,
      ...(row.email ? { email: row.email } : {}),
    },
    recipientSubject: row.recipient_subject,
    validUntil: toIsoString(row.valid_until),
    workTitle: row.work_title,
    workspaceId: row.workspace_id,
  };
}

function mapNotification(
  row: NotificationRow,
  deliveries: NotificationDeliveryResponse[],
): NotificationResponse {
  return {
    body: row.body,
    createdAt: toIsoString(row.created_at),
    dedupeKey: row.dedupe_key,
    deliveries,
    id: row.id,
    occurredAt: toIsoString(row.occurred_at),
    recipientSubject: row.recipient_subject,
    title: row.title,
    type: row.type,
    workspaceId: row.workspace_id,
    ...(row.detection_id ? { detectionId: row.detection_id } : {}),
    ...(row.license_id ? { licenseId: row.license_id } : {}),
    ...(row.read_at ? { readAt: toIsoString(row.read_at) } : {}),
    ...(row.valid_until ? { validUntil: toIsoString(row.valid_until) } : {}),
    ...(row.work_id ? { workId: row.work_id } : {}),
  };
}

function mapDelivery(row: DeliveryRow): NotificationDeliveryResponse {
  return {
    attempts: row.attempts,
    channel: row.channel,
    createdAt: toIsoString(row.created_at),
    id: row.id,
    notificationId: row.notification_id,
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
    ...(row.last_error ? { lastError: row.last_error } : {}),
    ...(row.provider ? { provider: row.provider } : {}),
    ...(row.provider_message_id
      ? { providerMessageId: row.provider_message_id }
      : {}),
    ...(row.recipient_address
      ? { recipientAddress: row.recipient_address }
      : {}),
    ...(row.sent_at ? { sentAt: toIsoString(row.sent_at) } : {}),
  };
}
