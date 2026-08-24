import { escapeIdentifier, escapeLiteral } from "pg";

import {
  assertPostgresMigrationRole,
  createPostgresPool,
} from "../index.js";

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("MIGRATION_DATABASE_URL 환경 변수가 필요합니다.");
}

const roleName = requiredRoleName("RUNTIME_DATABASE_ROLE");
const password = requiredPassword("RUNTIME_DATABASE_PASSWORD");
const component = requiredComponent();
const groupRole = `artist_guild_${component}_runtime`;
const reserved = new Set([
  "artist_guild_runtime",
  "artist_guild_api_runtime",
  "artist_guild_worker_runtime",
  "artist_guild_scheduler_runtime",
]);
if (reserved.has(roleName)) {
  throw new Error("LOGIN 역할은 예약된 NOLOGIN 그룹 역할과 달라야 합니다.");
}

const pool = createPostgresPool({ connectionString, maxConnections: 1 });
try {
  await assertPostgresMigrationRole(
    pool,
    process.env.DATABASE_EXPECTED_MIGRATION_ROLE,
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('artist_guild_runtime_role_provision'))",
    );
    const exists = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists`,
      [roleName],
    );
    const identifier = escapeIdentifier(roleName);
    const passwordLiteral = escapeLiteral(password);
    if (exists.rows[0]?.exists) {
      await client.query(
        `ALTER ROLE ${identifier} LOGIN PASSWORD ${passwordLiteral}
         NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT`,
      );
    } else {
      await client.query(
        `CREATE ROLE ${identifier} LOGIN PASSWORD ${passwordLiteral}
         NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT`,
      );
    }
    for (const group of [
      "artist_guild_api_runtime",
      "artist_guild_worker_runtime",
      "artist_guild_scheduler_runtime",
    ]) {
      if (group === groupRole) {
        await client.query(`GRANT ${escapeIdentifier(group)} TO ${identifier}`);
      } else {
        await client.query(`REVOKE ${escapeIdentifier(group)} FROM ${identifier}`);
      }
    }
    await client.query(`REVOKE CREATE ON SCHEMA public FROM ${identifier}`);
    await client.query(`ALTER ROLE ${identifier} SET search_path = public, pg_catalog`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  process.stdout.write(`${JSON.stringify({
    component,
    event: "database_runtime_role_provisioned",
    roleName,
  })}\n`);
} finally {
  await pool.end();
}

function requiredRoleName(name: string): string {
  const value = process.env[name]?.trim() ?? "";
  if (!/^[a-z_][a-z0-9_]{0,62}$/u.test(value)) {
    throw new Error(`${name}은 안전한 소문자 PostgreSQL 역할 이름이어야 합니다.`);
  }
  return value;
}

function requiredPassword(name: string): string {
  const value = process.env[name] ?? "";
  if (value.length < 16 || value.length > 1_024 || /[\r\n\0]/u.test(value)) {
    throw new Error(`${name}은 개행 없이 16~1024자여야 합니다.`);
  }
  return value;
}

function requiredComponent(): "api" | "scheduler" | "worker" {
  const value = process.env.RUNTIME_DATABASE_COMPONENT?.trim();
  if (value !== "api" && value !== "worker" && value !== "scheduler") {
    throw new Error(
      "RUNTIME_DATABASE_COMPONENT는 api, worker, scheduler 중 하나여야 합니다.",
    );
  }
  return value;
}
