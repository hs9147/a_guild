import { Pool, type PoolConfig } from "pg";

export interface PostgresPoolOptions {
  connectionString: string;
  maxConnections?: number;
}

export function createPostgresPool(options: PostgresPoolOptions): Pool {
  const config: PoolConfig = {
    allowExitOnIdle: false,
    connectionString: options.connectionString,
    idleTimeoutMillis: 30_000,
    max: options.maxConnections ?? 10,
  };

  return new Pool(config);
}
