import { describe, expect, it } from "vitest";
import { createPostgresPool } from "../src/index.js";
import { MIGRATIONS } from "../src/postgres/migrations.js";

// Dedicated empty scratch database only; all DDL/data is rolled back, not production.
const url = process.env.TEST_MEDIA_UPGRADE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite("079 to 080 independent media upgrade", () => {
  it("keeps historical data and monitoring opt-in while installing new defaults and guards", async () => {
    const pool = createPostgresPool({ connectionString: url! });
    const client = await pool.connect();
    try {
      const database = (await client.query("SELECT current_database() AS name")).rows[0].name;
      if (!String(database).startsWith("artist_guild_media_upgrade_test")) throw new Error("Use a dedicated artist_guild_media_upgrade_test database");
      await client.query("BEGIN");
      for (const migration of MIGRATIONS.filter((item) => item.id < "080")) await client.query(migration.sql);
      await client.query(`INSERT INTO works (id, workspace_id, title, status, created_at, updated_at, created_by_subject, current_revision_number, ai_declared_by_subject, ai_declared_at, publication_urls, monitoring_configuration_changed_at, monitoring_configuration_changed_by_subject)
        VALUES ('legacy-media', 'legacy-space', '기존 작품', 'draft', '2026-08-01', '2026-08-01', 'legacy-registrar', 1, 'legacy-registrar', '2026-08-01', '[]', '2026-08-01', 'legacy-registrar')`);
      await client.query(`INSERT INTO work_metadata_revisions (workspace_id, work_id, revision_number, title, publication_urls, changed_by_subject, changed_at, ai_declared_by_subject, ai_declared_at)
        VALUES ('legacy-space', 'legacy-media', 1, '기존 작품', '[]', 'legacy-registrar', '2026-08-01', 'legacy-registrar', '2026-08-01')`);
      const before = (await client.query("SELECT * FROM works WHERE id = 'legacy-media'")).rows[0];
      expect(before.monitoring_enabled).toBe(true);
      await client.query(MIGRATIONS.find((item) => item.id === "080_work_media_credits")!.sql);
      const after = (await client.query("SELECT * FROM works WHERE id = 'legacy-media'")).rows[0];
      expect(after).toEqual({ ...before, medium: "unspecified", contributors: [] });
      expect((await client.query("SELECT medium, contributors FROM work_metadata_revisions WHERE work_id = 'legacy-media'")).rows[0]).toEqual({ medium: "unspecified", contributors: [] });
      expect((await client.query("SELECT column_default FROM information_schema.columns WHERE table_name = 'works' AND column_name = 'monitoring_enabled'")).rows[0].column_default).toBe("false");
      expect((await client.query("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'work_metadata_revisions'::regclass")).rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
      await expect(client.query("UPDATE works SET medium = 'music' WHERE id = 'legacy-media'")).rejects.toThrow(/next revision/u);
    } finally {
      await client.query("ROLLBACK"); client.release(); await pool.end();
    }
  }, 30_000);
});
