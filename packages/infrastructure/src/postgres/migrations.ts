import type { Pool } from "pg";

import {
  CORE_SCHEMA_MIGRATION_ID,
  CORE_SCHEMA_SQL,
  EVENT_INBOX_MIGRATION_ID,
  EVENT_INBOX_SQL,
  IDENTITY_WORKSPACE_MIGRATION_ID,
  IDENTITY_WORKSPACE_SQL,
  MONITORING_ALLOWLIST_MIGRATION_ID,
  MONITORING_ALLOWLIST_SQL,
  MONITORING_RUN_CONCURRENCY_MIGRATION_ID,
  MONITORING_RUN_CONCURRENCY_SQL,
  MONITORING_RUN_HISTORY_MIGRATION_ID,
  MONITORING_RUN_HISTORY_SQL,
  MONITORING_RUNS_MIGRATION_ID,
  MONITORING_RUNS_SQL,
  TIMELINE_SEQUENCE_MIGRATION_ID,
  TIMELINE_SEQUENCE_SQL,
  TRANSACTIONAL_OUTBOX_MIGRATION_ID,
  TRANSACTIONAL_OUTBOX_SQL,
  WORKSPACE_RLS_MIGRATION_ID,
  WORKSPACE_RLS_SQL,
  VAULT_FILES_MIGRATION_ID,
  VAULT_FILES_RLS_MIGRATION_ID,
  VAULT_FILES_RLS_SQL,
  VAULT_FILES_SQL,
  VAULT_FORMAT_BACKFILL_MIGRATION_ID,
  VAULT_FORMAT_BACKFILL_SQL,
  VAULT_FORMAT_VALIDATION_MIGRATION_ID,
  VAULT_FORMAT_VALIDATION_SQL,
  VAULT_MALWARE_SCAN_MIGRATION_ID,
  VAULT_MALWARE_SCAN_SQL,
  VAULT_PUBLICATION_MIGRATION_ID,
  VAULT_PUBLICATION_SQL,
  VAULT_SIGNATURE_MIGRATION_ID,
  VAULT_SIGNATURE_SQL,
} from "./schema.js";

const MIGRATIONS = [
  {
    id: CORE_SCHEMA_MIGRATION_ID,
    sql: CORE_SCHEMA_SQL,
  },
  {
    id: TIMELINE_SEQUENCE_MIGRATION_ID,
    sql: TIMELINE_SEQUENCE_SQL,
  },
  {
    id: TRANSACTIONAL_OUTBOX_MIGRATION_ID,
    sql: TRANSACTIONAL_OUTBOX_SQL,
  },
  {
    id: EVENT_INBOX_MIGRATION_ID,
    sql: EVENT_INBOX_SQL,
  },
  {
    id: IDENTITY_WORKSPACE_MIGRATION_ID,
    sql: IDENTITY_WORKSPACE_SQL,
  },
  {
    id: WORKSPACE_RLS_MIGRATION_ID,
    sql: WORKSPACE_RLS_SQL,
  },
  {
    id: VAULT_FILES_MIGRATION_ID,
    sql: VAULT_FILES_SQL,
  },
  {
    id: VAULT_FILES_RLS_MIGRATION_ID,
    sql: VAULT_FILES_RLS_SQL,
  },
  {
    id: VAULT_SIGNATURE_MIGRATION_ID,
    sql: VAULT_SIGNATURE_SQL,
  },
  {
    id: VAULT_MALWARE_SCAN_MIGRATION_ID,
    sql: VAULT_MALWARE_SCAN_SQL,
  },
  {
    id: VAULT_FORMAT_VALIDATION_MIGRATION_ID,
    sql: VAULT_FORMAT_VALIDATION_SQL,
  },
  {
    id: VAULT_FORMAT_BACKFILL_MIGRATION_ID,
    sql: VAULT_FORMAT_BACKFILL_SQL,
  },
  {
    id: VAULT_PUBLICATION_MIGRATION_ID,
    sql: VAULT_PUBLICATION_SQL,
  },
  {
    id: MONITORING_RUNS_MIGRATION_ID,
    sql: MONITORING_RUNS_SQL,
  },
  {
    id: MONITORING_RUN_CONCURRENCY_MIGRATION_ID,
    sql: MONITORING_RUN_CONCURRENCY_SQL,
  },
  {
    id: MONITORING_ALLOWLIST_MIGRATION_ID,
    sql: MONITORING_ALLOWLIST_SQL,
  },
  {
    id: MONITORING_RUN_HISTORY_MIGRATION_ID,
    sql: MONITORING_RUN_HISTORY_SQL,
  },
] as const;

export async function runPostgresMigrations(pool: Pool): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('artist_guild_migrations'))",
    );
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    for (const migration of MIGRATIONS) {
      const applied = await client.query<{ id: string }>(
        "SELECT id FROM schema_migrations WHERE id = $1",
        [migration.id],
      );

      if (applied.rowCount === 0) {
        await client.query(migration.sql);
        await client.query(
          "INSERT INTO schema_migrations (id) VALUES ($1)",
          [migration.id],
        );
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
