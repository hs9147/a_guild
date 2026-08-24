import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import {
  assertPostgresRuntimeRole,
  preparePostgresRuntime,
} from "../src/index.js";

describe("PostgreSQL runtime role guard", () => {
  it("accepts the exact least-privilege role", async () => {
    const pool = rolePool({ rolname: "artist_guild_api_prod" });

    await expect(assertPostgresRuntimeRole(pool, {
      expectedRole: "artist_guild_api_prod",
    })).resolves.toMatchObject({
      bypassRls: false,
      canCreateSchemaObjects: false,
      roleName: "artist_guild_api_prod",
      superuser: false,
    });
  });

  it("rejects every role capability that could bypass tenant isolation", async () => {
    const pool = rolePool({
      can_create_schema_objects: true,
      rolbypassrls: true,
      rolcreaterole: true,
      rolname: "unsafe_runtime",
      rolsuper: true,
    });

    await expect(assertPostgresRuntimeRole(pool)).rejects.toThrow(
      /SUPERUSER, BYPASSRLS, CREATEROLE, SCHEMA_CREATE/u,
    );
  });

  it("never lets a production application run migrations", async () => {
    let migrated = false;
    const pool = rolePool({ rolname: "runtime" }) as Pool;

    await expect(preparePostgresRuntime(
      pool,
      async () => { migrated = true; },
      { nodeEnv: "production", runMigrations: true },
    )).rejects.toThrow(/별도 migration 역할/u);
    expect(migrated).toBe(false);
  });
});

function rolePool(overrides: Partial<{
  can_create_schema_objects: boolean;
  rolbypassrls: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolname: string;
  rolreplication: boolean;
  rolsuper: boolean;
}> = {}): Pick<Pool, "query"> {
  const row = {
    can_create_schema_objects: false,
    rolbypassrls: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolname: "runtime",
    rolreplication: false,
    rolsuper: false,
    ...overrides,
  };
  return {
    query: (async () => ({ rows: [row] })) as Pool["query"],
  };
}
