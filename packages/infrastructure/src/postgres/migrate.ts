import {
  createPostgresPool,
  runPostgresMigrations,
} from "../index.js";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL 환경 변수가 필요합니다.");
}

const pool = createPostgresPool({ connectionString });

try {
  await runPostgresMigrations(pool);
  process.stdout.write(
    `${JSON.stringify({ event: "database_migrated" })}\n`,
  );
} finally {
  await pool.end();
}
