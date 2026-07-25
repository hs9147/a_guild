import type { Pool } from "pg";

import {
  CORE_SCHEMA_MIGRATION_ID,
  CORE_SCHEMA_SQL,
  TIMELINE_SEQUENCE_MIGRATION_ID,
  TIMELINE_SEQUENCE_SQL,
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
