import {
  assertPostgresMigrationRole,
  createPostgresPool,
  runPostgresMigrations,
} from "../index.js";

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("MIGRATION_DATABASE_URL 환경 변수가 필요합니다.");
}

const pool = createPostgresPool({ connectionString });

try {
  await assertPostgresMigrationRole(
    pool,
    process.env.DATABASE_EXPECTED_MIGRATION_ROLE,
  );
  await runPostgresMigrations(pool);
  process.stdout.write(
    `${JSON.stringify({ event: "database_migrated" })}\n`,
  );
} finally {
  await pool.end();
}
