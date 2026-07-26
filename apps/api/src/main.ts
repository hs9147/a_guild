import {
  createPostgresPool,
  createPostgresRepositories,
  S3VaultObjectStore,
  runPostgresMigrations,
} from "@artist-guild/infrastructure";

import { createAppContext } from "./app-context.js";
import { createOidcAuthenticatorFromEnvironment } from "./auth/oidc-authenticator.js";
import { createServer } from "./server.js";

const host = process.env.API_HOST ?? "127.0.0.1";
const port = Number.parseInt(process.env.API_PORT ?? "4000", 10);
const databaseUrl = process.env.DATABASE_URL;
const authenticator = createOidcAuthenticatorFromEnvironment(process.env);
const vaultBucket = process.env.VAULT_SOURCE_BUCKET?.trim();
const hasS3VaultConfiguration = Boolean(
  vaultBucket ||
    process.env.VAULT_S3_ENDPOINT ||
    process.env.VAULT_KMS_KEY_ID ||
    process.env.VAULT_EXPECTED_BUCKET_OWNER,
);

if (hasS3VaultConfiguration && !vaultBucket) {
  throw new Error(
    "S3 Vault 설정에는 VAULT_SOURCE_BUCKET이 필요합니다.",
  );
}

if (!vaultBucket && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 VAULT_SOURCE_BUCKET 설정이 필요합니다.",
  );
}

if (!authenticator && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 OIDC_ISSUER, OIDC_AUDIENCE, OIDC_JWKS_URL 설정이 필요합니다.",
  );
}
const pool = databaseUrl
  ? createPostgresPool({ connectionString: databaseUrl })
  : null;
const shouldRunMigrations =
  process.env.RUN_DATABASE_MIGRATIONS === "true" ||
  process.env.NODE_ENV !== "production";

if (pool && shouldRunMigrations) {
  await runPostgresMigrations(pool);
}

const context = createAppContext({
  ...(authenticator ? { authenticator } : {}),
  ...(pool
    ? { repositories: createPostgresRepositories(pool) }
    : {}),
  ...(vaultBucket
    ? {
        vaultObjectStore: new S3VaultObjectStore(vaultBucket, {
          ...(process.env.AWS_REGION
            ? { region: process.env.AWS_REGION }
            : {}),
          ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
            ? {
                expectedBucketOwner:
                  process.env.VAULT_EXPECTED_BUCKET_OWNER,
              }
            : {}),
          ...(process.env.VAULT_KMS_KEY_ID
            ? { kmsKeyId: process.env.VAULT_KMS_KEY_ID }
            : {}),
          ...(process.env.VAULT_S3_ENDPOINT
            ? { endpoint: process.env.VAULT_S3_ENDPOINT }
            : {}),
          ...(process.env.VAULT_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        }),
      }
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
