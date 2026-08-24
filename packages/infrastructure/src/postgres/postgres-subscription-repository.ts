import type {
  SubscriptionRevisionSource,
  SubscriptionPlan,
  SubscriptionStatus,
} from "@artist-guild/contracts";
import type {
  ApplySubscriptionProviderEventInput,
  ApplySubscriptionProviderEventResult,
  SubscriptionRecord,
  SubscriptionRepository,
  SubscriptionRevisionRecord,
} from "@artist-guild/domain";
import { DomainConflictError } from "@artist-guild/domain";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { insertOutboxEvents } from "./outbox-writer.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface SubscriptionRow extends QueryResultRow {
  changed_by_subject: string;
  current_revision_number: number;
  effective_at: Date | string;
  max_monthly_monitoring_runs: null | number;
  max_storage_bytes: bigint | null | string;
  max_works: null | number;
  minimum_monitoring_interval_minutes: number;
  plan: SubscriptionPlan;
  provider: null | string;
  provider_customer_id: null | string;
  provider_subscription_id: null | string;
  status: SubscriptionStatus;
  updated_at: Date | string;
  workspace_id: string;
}

interface SubscriptionRevisionRow extends QueryResultRow {
  changed_by_subject: string;
  effective_at: Date | string;
  max_monthly_monitoring_runs: null | number;
  max_storage_bytes: bigint | null | string;
  max_works: null | number;
  minimum_monitoring_interval_minutes: number;
  plan: SubscriptionPlan;
  provider: null | string;
  provider_customer_id: null | string;
  provider_event_id: null | string;
  provider_subscription_id: null | string;
  revision_number: number;
  source: SubscriptionRevisionSource;
  status: SubscriptionStatus;
  workspace_id: string;
}

export class PostgresSubscriptionRepository
  implements SubscriptionRepository
{
  constructor(private readonly pool: Pool) {}

  async applyProviderEvent(
    input: ApplySubscriptionProviderEventInput,
  ): Promise<ApplySubscriptionProviderEventResult> {
    return withWorkspaceTransaction(this.pool, input.workspaceId, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`subscription-provider:${input.workspaceId}`],
      );
      const currentResult = await client.query<SubscriptionRow>(
        `SELECT * FROM workspace_subscriptions
         WHERE workspace_id = $1 FOR UPDATE`,
        [input.workspaceId],
      );
      const currentRow = currentResult.rows[0];
      if (!currentRow) throw new Error("구독 기본 원장을 찾을 수 없습니다.");
      const current = mapSubscription(currentRow);
      const existing = await client.query<{ payload_sha256: string }>(
        `SELECT payload_sha256 FROM subscription_provider_events
         WHERE workspace_id = $1 AND provider = $2 AND provider_event_id = $3`,
        [input.workspaceId, input.provider, input.eventId],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].payload_sha256 !== input.payloadSha256) {
          throw new DomainConflictError(
            "같은 구독 공급자 이벤트 ID에 다른 payload가 전달되었습니다.",
          );
        }
        return { outcome: "duplicate", record: current };
      }

      if (
        current.provider &&
        Date.parse(input.occurredAt) <= Date.parse(current.effectiveAt)
      ) {
        await insertProviderEvent(client, input, false, null);
        return { outcome: "stale", record: current };
      }

      const next: SubscriptionRecord = {
        changedBySubject: `subscription-webhook:${input.provider}`,
        currentRevisionNumber: current.currentRevisionNumber + 1,
        effectiveAt: input.occurredAt,
        limits: input.limits,
        plan: input.plan,
        provider: input.provider,
        providerCustomerId: input.providerCustomerId,
        providerSubscriptionId: input.providerSubscriptionId,
        status: input.status,
        updatedAt: input.receivedAt,
        workspaceId: input.workspaceId,
      };
      await insertRevision(client, next, {
        providerEventId: input.eventId,
        source: "provider_webhook",
      });
      await client.query(
        `UPDATE workspace_subscriptions SET
           plan = $2, status = $3, max_works = $4, max_storage_bytes = $5,
           max_monthly_monitoring_runs = $6,
           minimum_monitoring_interval_minutes = $7, provider = $8,
           provider_customer_id = $9, provider_subscription_id = $10,
           effective_at = $11, changed_by_subject = $12, updated_at = $13,
           current_revision_number = $14
         WHERE workspace_id = $1`,
        subscriptionValues(next),
      );
      await insertProviderEvent(
        client,
        input,
        true,
        next.currentRevisionNumber,
      );
      await insertOutboxEvents(client, [
        {
          aggregateId: next.workspaceId,
          aggregateType: "subscription",
          id: input.outboxEventId,
          occurredAt: input.occurredAt,
          payload: {
            plan: next.plan,
            provider: input.provider,
            providerEventId: input.eventId,
            revisionNumber: next.currentRevisionNumber,
            status: next.status,
          },
          type: "subscription.changed",
          version: 1,
          workspaceId: next.workspaceId,
        },
      ]);
      return { outcome: "applied", record: next };
    });
  }

  async findByWorkspace(workspaceId: string): Promise<SubscriptionRecord | null> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<SubscriptionRow>(
        "SELECT * FROM workspace_subscriptions WHERE workspace_id = $1",
        [workspaceId],
      );
      return result.rows[0] ? mapSubscription(result.rows[0]) : null;
    });
  }

  async findRevisions(
    workspaceId: string,
  ): Promise<SubscriptionRevisionRecord[]> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<SubscriptionRevisionRow>(
        `SELECT * FROM workspace_subscription_revisions
         WHERE workspace_id = $1 ORDER BY revision_number ASC`,
        [workspaceId],
      );
      return result.rows.map(mapRevision);
    });
  }

  async getUsage(workspaceId: string, monthStart: string, now: string) {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<{
        monitoring_runs: string;
        storage_bytes: string;
        work_count: string;
      }>(
        `
          SELECT
            (SELECT count(*) FROM works WHERE workspace_id = $1)::text
              AS work_count,
            (SELECT COALESCE(sum(COALESCE(actual_size_bytes, expected_size_bytes)), 0)
             FROM vault_files WHERE workspace_id = $1)::text AS storage_bytes,
            (SELECT count(*) FROM monitoring_runs
             WHERE workspace_id = $1 AND started_at >= $2 AND started_at <= $3)::text
              AS monitoring_runs
        `,
        [workspaceId, monthStart, now],
      );
      const row = result.rows[0]!;
      return {
        monitoringRunsThisMonth: Number(row.monitoring_runs),
        storageBytes: Number(row.storage_bytes),
        workCount: Number(row.work_count),
      };
    });
  }

  async save(record: SubscriptionRecord): Promise<void> {
    await withWorkspaceTransaction(this.pool, record.workspaceId, async (client) => {
      const inserted = await client.query<{ workspace_id: string }>(
        `
          INSERT INTO workspace_subscriptions (
            workspace_id, plan, status, max_works, max_storage_bytes,
            max_monthly_monitoring_runs, minimum_monitoring_interval_minutes,
            provider, provider_customer_id, provider_subscription_id, effective_at,
            changed_by_subject, updated_at, current_revision_number
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
          ON CONFLICT (workspace_id) DO NOTHING
          RETURNING workspace_id
        `,
        subscriptionValues(record),
      );
      if (inserted.rowCount === 1) {
        await insertRevision(client, record, { source: "free_default" });
      }
    });
  }
}

function mapSubscription(row: SubscriptionRow): SubscriptionRecord {
  return {
    changedBySubject: row.changed_by_subject,
    currentRevisionNumber: row.current_revision_number,
    effectiveAt: toIsoString(row.effective_at),
    limits: {
      ...(row.max_monthly_monitoring_runs !== null
        ? { maxMonthlyMonitoringRuns: row.max_monthly_monitoring_runs }
        : {}),
      ...(row.max_storage_bytes !== null
        ? { maxStorageBytes: Number(row.max_storage_bytes) }
        : {}),
      ...(row.max_works !== null ? { maxWorks: row.max_works } : {}),
      minimumMonitoringIntervalMinutes:
        row.minimum_monitoring_interval_minutes,
    },
    plan: row.plan,
    ...(row.provider ? { provider: row.provider } : {}),
    ...(row.provider_customer_id
      ? { providerCustomerId: row.provider_customer_id }
      : {}),
    ...(row.provider_subscription_id
      ? { providerSubscriptionId: row.provider_subscription_id }
      : {}),
    status: row.status,
    updatedAt: toIsoString(row.updated_at),
    workspaceId: row.workspace_id,
  };
}

function subscriptionValues(record: SubscriptionRecord): unknown[] {
  return [
    record.workspaceId,
    record.plan,
    record.status,
    record.limits.maxWorks ?? null,
    record.limits.maxStorageBytes ?? null,
    record.limits.maxMonthlyMonitoringRuns ?? null,
    record.limits.minimumMonitoringIntervalMinutes,
    record.provider ?? null,
    record.providerCustomerId ?? null,
    record.providerSubscriptionId ?? null,
    record.effectiveAt,
    record.changedBySubject,
    record.updatedAt,
    record.currentRevisionNumber,
  ];
}

async function insertRevision(
  client: PoolClient,
  record: SubscriptionRecord,
  input: {
    providerEventId?: string;
    source: SubscriptionRevisionSource;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO workspace_subscription_revisions (
       workspace_id, revision_number, source, provider, provider_event_id,
       plan, status, max_works, max_storage_bytes,
       max_monthly_monitoring_runs, minimum_monitoring_interval_minutes,
       provider_customer_id, provider_subscription_id, effective_at,
       changed_by_subject, recorded_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      record.workspaceId,
      record.currentRevisionNumber,
      input.source,
      record.provider ?? null,
      input.providerEventId ?? null,
      record.plan,
      record.status,
      record.limits.maxWorks ?? null,
      record.limits.maxStorageBytes ?? null,
      record.limits.maxMonthlyMonitoringRuns ?? null,
      record.limits.minimumMonitoringIntervalMinutes,
      record.providerCustomerId ?? null,
      record.providerSubscriptionId ?? null,
      record.effectiveAt,
      record.changedBySubject,
      record.updatedAt,
    ],
  );
}

async function insertProviderEvent(
  client: PoolClient,
  input: ApplySubscriptionProviderEventInput,
  applied: boolean,
  revisionNumber: number | null,
): Promise<void> {
  await client.query(
    `INSERT INTO subscription_provider_events (
       provider, provider_event_id, workspace_id, provider_customer_id,
       provider_subscription_id, payload_sha256, occurred_at, received_at,
       applied, ignored_reason, applied_revision_number
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      input.provider,
      input.eventId,
      input.workspaceId,
      input.providerCustomerId,
      input.providerSubscriptionId,
      input.payloadSha256,
      input.occurredAt,
      input.receivedAt,
      applied,
      applied ? null : "stale",
      revisionNumber,
    ],
  );
}

function mapRevision(row: SubscriptionRevisionRow): SubscriptionRevisionRecord {
  return {
    changedBySubject: row.changed_by_subject,
    effectiveAt: toIsoString(row.effective_at),
    limits: mapLimits(row),
    plan: row.plan,
    ...(row.provider ? { provider: row.provider } : {}),
    ...(row.provider_customer_id
      ? { providerCustomerId: row.provider_customer_id }
      : {}),
    ...(row.provider_event_id
      ? { providerEventId: row.provider_event_id }
      : {}),
    ...(row.provider_subscription_id
      ? { providerSubscriptionId: row.provider_subscription_id }
      : {}),
    revisionNumber: row.revision_number,
    source: row.source,
    status: row.status,
    workspaceId: row.workspace_id,
  };
}

function mapLimits(row: {
  max_monthly_monitoring_runs: null | number;
  max_storage_bytes: bigint | null | string;
  max_works: null | number;
  minimum_monitoring_interval_minutes: number;
}) {
  return {
    ...(row.max_monthly_monitoring_runs !== null
      ? { maxMonthlyMonitoringRuns: row.max_monthly_monitoring_runs }
      : {}),
    ...(row.max_storage_bytes !== null
      ? { maxStorageBytes: Number(row.max_storage_bytes) }
      : {}),
    ...(row.max_works !== null ? { maxWorks: row.max_works } : {}),
    minimumMonitoringIntervalMinutes: row.minimum_monitoring_interval_minutes,
  };
}
