import {
  createPostgresPool,
  createPostgresRepositories,
  runPostgresMigrations,
} from "@artist-guild/infrastructure";

import { createAppContext } from "./app-context.js";
import { createServer } from "./server.js";

const host = process.env.API_HOST ?? "127.0.0.1";
const port = Number.parseInt(process.env.API_PORT ?? "4000", 10);
const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl
  ? createPostgresPool({ connectionString: databaseUrl })
  : null;

if (pool) {
  await runPostgresMigrations(pool);
}

const context = createAppContext({
  ...(pool
    ? { repositories: createPostgresRepositories(pool) }
    : {}),
});
const app = createServer({ context, logger: true });

if (pool) {
  app.addHook("onClose", async () => {
    await pool.end();
  });
}

await app.listen({ host, port });

const shutdown = async (signal: string): Promise<void> => {
  app.log.info({ signal }, "Shutting down API");
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
