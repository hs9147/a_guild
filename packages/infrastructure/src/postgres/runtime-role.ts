import type { Pool, QueryResultRow } from "pg";

export interface PostgresRuntimeRoleInfo {
  canCreateDatabase: boolean;
  canCreateRole: boolean;
  canCreateSchemaObjects: boolean;
  bypassRls: boolean;
  replication: boolean;
  roleName: string;
  superuser: boolean;
}

interface RuntimeRoleRow extends QueryResultRow {
  can_create_schema_objects: boolean;
  rolbypassrls: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolname: string;
  rolreplication: boolean;
  rolsuper: boolean;
}

export async function inspectPostgresRuntimeRole(
  pool: Pick<Pool, "query">,
): Promise<PostgresRuntimeRoleInfo> {
  const result = await pool.query<RuntimeRoleRow>(
    `SELECT role.rolname, role.rolsuper, role.rolbypassrls,
       role.rolcreatedb, role.rolcreaterole, role.rolreplication,
       has_schema_privilege(current_user, 'public', 'CREATE')
         AS can_create_schema_objects
     FROM pg_roles role
     WHERE role.rolname = current_user`,
  );
  const row = result.rows[0];
  if (!row) throw new Error("현재 PostgreSQL 역할을 확인할 수 없습니다.");
  return {
    bypassRls: row.rolbypassrls,
    canCreateDatabase: row.rolcreatedb,
    canCreateRole: row.rolcreaterole,
    canCreateSchemaObjects: row.can_create_schema_objects,
    replication: row.rolreplication,
    roleName: row.rolname,
    superuser: row.rolsuper,
  };
}

export async function assertPostgresRuntimeRole(
  pool: Pick<Pool, "query">,
  options: { expectedRole?: string } = {},
): Promise<PostgresRuntimeRoleInfo> {
  const info = await inspectPostgresRuntimeRole(pool);
  const expectedRole = options.expectedRole?.trim();
  if (expectedRole && info.roleName !== expectedRole) {
    throw new Error(
      `PostgreSQL runtime 역할이 일치하지 않습니다. expected=${expectedRole}, actual=${info.roleName}`,
    );
  }
  const unsafe = [
    info.superuser ? "SUPERUSER" : null,
    info.bypassRls ? "BYPASSRLS" : null,
    info.canCreateDatabase ? "CREATEDB" : null,
    info.canCreateRole ? "CREATEROLE" : null,
    info.replication ? "REPLICATION" : null,
    info.canCreateSchemaObjects ? "SCHEMA_CREATE" : null,
  ].filter((value): value is string => Boolean(value));
  if (unsafe.length > 0) {
    throw new Error(
      `안전하지 않은 PostgreSQL runtime 역할입니다: ${unsafe.join(", ")}`,
    );
  }
  return info;
}

export async function assertPostgresMigrationRole(
  pool: Pick<Pool, "query">,
  expectedRole?: string,
): Promise<string> {
  const result = await pool.query<{ role_name: string } & QueryResultRow>(
    `SELECT current_user AS role_name`,
  );
  const roleName = result.rows[0]?.role_name;
  if (!roleName) throw new Error("현재 PostgreSQL migration 역할을 확인할 수 없습니다.");
  const expected = expectedRole?.trim();
  if (expected && roleName !== expected) {
    throw new Error(
      `PostgreSQL migration 역할이 일치하지 않습니다. expected=${expected}, actual=${roleName}`,
    );
  }
  return roleName;
}

export interface PreparePostgresRuntimeOptions {
  expectedRole?: string;
  nodeEnv?: string;
  runMigrations?: boolean;
  verifyRole?: boolean;
}

export async function preparePostgresRuntime(
  pool: Pool,
  migrate: (pool: Pool) => Promise<void>,
  options: PreparePostgresRuntimeOptions = {},
): Promise<void> {
  const production = options.nodeEnv === "production";
  if (production && options.runMigrations) {
    throw new Error(
      "production 애플리케이션은 자체 마이그레이션을 실행할 수 없습니다. 별도 migration 역할을 사용하세요.",
    );
  }
  if (options.runMigrations) await migrate(pool);
  if (production || options.verifyRole) {
    await assertPostgresRuntimeRole(pool, {
      ...(options.expectedRole ? { expectedRole: options.expectedRole } : {}),
    });
  }
}
