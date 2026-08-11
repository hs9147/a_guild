import {
  createPostgresPool,
  createPostgresRepositories,
  HmacEvidenceManifestIntegrity,
  HmacLicenseSignatureWebhookVerifier,
  HttpJsonLicenseSignatureProvider,
  PdfLibEvidenceRenderer,
  PdfLibLicenseRenderer,
  S3VaultObjectStore,
  S3CaseCaptureObjectStore,
  S3MonitoringProviderBillingSourceStore,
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
const caseEvidenceBucket = process.env.CASE_EVIDENCE_BUCKET?.trim();
const caseCaptureBucket = process.env.CASE_CAPTURE_BUCKET?.trim();
const vaultPublicBucket = process.env.VAULT_PUBLIC_BUCKET?.trim();
const monitoringBillingSourceBucket =
  process.env.MONITORING_BILLING_SOURCE_BUCKET?.trim();
const hasS3VaultConfiguration = Boolean(
  vaultBucket ||
    process.env.VAULT_S3_ENDPOINT ||
    process.env.VAULT_KMS_KEY_ID ||
    process.env.VAULT_EXPECTED_BUCKET_OWNER,
);
const hasS3CaseEvidenceConfiguration = Boolean(
  caseEvidenceBucket ||
    process.env.CASE_EVIDENCE_S3_ENDPOINT ||
    process.env.CASE_EVIDENCE_KMS_KEY_ID ||
    process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER,
);
const hasMonitoringBillingSourceConfiguration = Boolean(
  monitoringBillingSourceBucket ||
    process.env.MONITORING_BILLING_SOURCE_S3_ENDPOINT ||
    process.env.MONITORING_BILLING_SOURCE_KMS_KEY_ID ||
    process.env.MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER,
);
const evidenceSigningSecret =
  process.env.EVIDENCE_SIGNING_SECRET?.trim();
const evidencePdfFontPath =
  process.env.EVIDENCE_PDF_FONT_PATH?.trim();
const licensePdfFontPath =
  process.env.LICENSE_PDF_FONT_PATH?.trim() || evidencePdfFontPath;
const licenseSignatureProviderId =
  process.env.LICENSE_SIGNATURE_PROVIDER_ID?.trim();
const licenseSignatureProviderUrl =
  process.env.LICENSE_SIGNATURE_PROVIDER_URL?.trim();
const licenseSignatureProviderAuthToken =
  process.env.LICENSE_SIGNATURE_PROVIDER_AUTH_TOKEN?.trim();
const licenseSignatureWebhookSecret =
  process.env.LICENSE_SIGNATURE_WEBHOOK_SECRET?.trim();
const hasLicenseSignatureConfiguration = Boolean(
  licenseSignatureProviderId ||
    licenseSignatureProviderUrl ||
    licenseSignatureProviderAuthToken ||
    licenseSignatureWebhookSecret,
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

if (hasS3CaseEvidenceConfiguration && !caseEvidenceBucket) {
  throw new Error(
    "S3 사건 증거 설정에는 CASE_EVIDENCE_BUCKET이 필요합니다.",
  );
}

if (!caseEvidenceBucket && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 CASE_EVIDENCE_BUCKET 설정이 필요합니다.",
  );
}

if (
  hasMonitoringBillingSourceConfiguration &&
  !monitoringBillingSourceBucket
) {
  throw new Error(
    "S3 청구 원문 설정에는 MONITORING_BILLING_SOURCE_BUCKET이 필요합니다.",
  );
}

if (!authenticator && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 OIDC_ISSUER, OIDC_AUDIENCE, OIDC_JWKS_URL 설정이 필요합니다.",
  );
}

if (!evidenceSigningSecret && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 EVIDENCE_SIGNING_SECRET 설정이 필요합니다.",
  );
}

if (!evidencePdfFontPath && process.env.NODE_ENV === "production") {
  throw new Error(
    "운영 환경에는 EVIDENCE_PDF_FONT_PATH 설정이 필요합니다.",
  );
}

if (
  hasLicenseSignatureConfiguration &&
  (!licenseSignatureProviderId ||
    !licenseSignatureProviderUrl ||
    !licenseSignatureWebhookSecret)
) {
  throw new Error(
    "전자서명 연동에는 LICENSE_SIGNATURE_PROVIDER_ID, LICENSE_SIGNATURE_PROVIDER_URL, LICENSE_SIGNATURE_WEBHOOK_SECRET 설정이 필요합니다.",
  );
}

if (
  hasLicenseSignatureConfiguration &&
  process.env.NODE_ENV === "production" &&
  !licenseSignatureProviderAuthToken
) {
  throw new Error(
    "운영 전자서명 연동에는 LICENSE_SIGNATURE_PROVIDER_AUTH_TOKEN 설정이 필요합니다.",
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
  evidenceIntegrity: new HmacEvidenceManifestIntegrity(
    evidenceSigningSecret ??
      "development-only-evidence-signing-secret-change-me",
    {
      keyId:
        process.env.EVIDENCE_SIGNING_KEY_ID?.trim() ||
        "development-evidence-hmac-v1",
      verificationKeys: evidenceVerificationKeys(
        process.env.EVIDENCE_VERIFICATION_KEYS_JSON,
      ),
    },
  ),
  evidencePdfRenderer: new PdfLibEvidenceRenderer({
    ...(evidencePdfFontPath ? { fontPath: evidencePdfFontPath } : {}),
  }),
  licensePdfRenderer: new PdfLibLicenseRenderer({
    ...(licensePdfFontPath ? { fontPath: licensePdfFontPath } : {}),
  }),
  ...(licenseSignatureProviderId &&
  licenseSignatureProviderUrl &&
  licenseSignatureWebhookSecret
    ? {
        licenseSignatureProvider: new HttpJsonLicenseSignatureProvider(
          licenseSignatureProviderId,
          licenseSignatureProviderUrl,
          {
            ...(licenseSignatureProviderAuthToken
              ? { authToken: licenseSignatureProviderAuthToken }
              : {}),
            maximumDocumentBytes: positiveInteger(
              process.env.LICENSE_SIGNATURE_PROVIDER_MAX_DOCUMENT_BYTES,
              20 * 1024 * 1024,
            ),
            maximumResponseBytes: positiveInteger(
              process.env.LICENSE_SIGNATURE_PROVIDER_MAX_RESPONSE_BYTES,
              64 * 1024,
            ),
            requireAuthToken: process.env.NODE_ENV === "production",
            requireHttps: process.env.NODE_ENV === "production",
            timeoutMs: positiveInteger(
              process.env.LICENSE_SIGNATURE_PROVIDER_TIMEOUT_MS,
              30_000,
            ),
          },
        ),
        licenseSignatureWebhookVerifier:
          new HmacLicenseSignatureWebhookVerifier(
            licenseSignatureProviderId,
            licenseSignatureWebhookSecret,
            {
              maximumAgeSeconds: positiveInteger(
                process.env.LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS,
                300,
              ),
            },
          ),
      }
    : {}),
  workspaceDeletionObjectStores: {
    ...(vaultBucket
      ? {
          vault_source: new S3VaultObjectStore(vaultBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
              ? { expectedBucketOwner: process.env.VAULT_EXPECTED_BUCKET_OWNER }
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
    ...(vaultPublicBucket
      ? {
          vault_public: new S3VaultObjectStore(vaultPublicBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
              ? { expectedBucketOwner: process.env.VAULT_EXPECTED_BUCKET_OWNER }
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
    ...(caseEvidenceBucket
      ? {
          case_evidence: new S3VaultObjectStore(caseEvidenceBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_ENDPOINT
              ? { endpoint: process.env.CASE_EVIDENCE_S3_ENDPOINT }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          }),
        }
      : {}),
    ...(caseCaptureBucket
      ? {
          case_capture: new S3CaseCaptureObjectStore(caseCaptureBucket, {
            ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
            ...(process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_CAPTURE_S3_ENDPOINT
              ? { endpoint: process.env.CASE_CAPTURE_S3_ENDPOINT }
              : {}),
            ...(process.env.CASE_CAPTURE_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          }),
        }
      : {}),
    ...(monitoringBillingSourceBucket
      ? {
          monitoring_billing_source:
            new S3MonitoringProviderBillingSourceStore(
              monitoringBillingSourceBucket,
              {
                ...(process.env.AWS_REGION
                  ? { region: process.env.AWS_REGION }
                  : {}),
                ...(process.env.MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER
                  ? {
                      expectedBucketOwner:
                        process.env
                          .MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER,
                    }
                  : {}),
                ...(process.env.MONITORING_BILLING_SOURCE_S3_ENDPOINT
                  ? {
                      endpoint:
                        process.env.MONITORING_BILLING_SOURCE_S3_ENDPOINT,
                    }
                  : {}),
                ...(process.env.MONITORING_BILLING_SOURCE_S3_FORCE_PATH_STYLE ===
                "true"
                  ? { forcePathStyle: true }
                  : {}),
              },
            ),
        }
      : {}),
  },
  ...(caseEvidenceBucket
    ? {
        caseEvidenceObjectStore: new S3VaultObjectStore(
          caseEvidenceBucket,
          {
            ...(process.env.AWS_REGION
              ? { region: process.env.AWS_REGION }
              : {}),
            ...(process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER
              ? {
                  expectedBucketOwner:
                    process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_KMS_KEY_ID
              ? {
                  kmsKeyId:
                    process.env.CASE_EVIDENCE_KMS_KEY_ID,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_ENDPOINT
              ? {
                  endpoint:
                    process.env.CASE_EVIDENCE_S3_ENDPOINT,
                }
              : {}),
            ...(process.env.CASE_EVIDENCE_S3_FORCE_PATH_STYLE ===
            "true"
              ? { forcePathStyle: true }
              : {}),
          },
        ),
        caseEvidenceOptions: {
          downloadTtlMs: positiveInteger(
            process.env.CASE_EVIDENCE_DOWNLOAD_TTL_MS,
            5 * 60_000,
          ),
          maxFileSizeBytes: positiveInteger(
            process.env.CASE_EVIDENCE_MAX_FILE_SIZE_BYTES,
            25 * 1024 * 1024,
          ),
        },
      }
    : {}),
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

function evidenceVerificationKeys(
  value: string | undefined,
): Record<string, string> {
  const normalized = value?.trim();

  if (!normalized) {
    return {};
  }

  const parsed: unknown = JSON.parse(normalized);

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed) ||
    Object.values(parsed).some((secret) => typeof secret !== "string")
  ) {
    throw new Error(
      "EVIDENCE_VERIFICATION_KEYS_JSON은 key ID와 비밀키 문자열의 JSON 객체여야 합니다.",
    );
  }

  return parsed as Record<string, string>;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : fallback;
}
