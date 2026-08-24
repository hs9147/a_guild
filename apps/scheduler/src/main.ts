import {
  LicenseExpirationNotificationSchedulerService,
  MonitoringProviderBillingMultiTargetSchedulerService,
  MonitoringProviderBillingImportService,
  MonitoringSchedulerService,
  WorkspaceDeletionSchedulerService,
  WorkspaceDeletionBackupProofSchedulerService,
  WorkspaceDeletionBackupProofService,
  WorkspaceDeletionService,
  WorkspaceRetentionExpirationSchedulerService,
  WorkspaceRetentionExpirationService,
} from "@artist-guild/domain";
import {
  createPostgresPool,
  AwsBackupRecoveryPointVerifier,
  ConfiguredMonitoringProviderBillingFetchTargetExecutor,
  EnvironmentMonitoringProviderBillingSecretResolver,
  PostgresMonitoringProviderBillingFetchRepository,
  PostgresMonitoringProviderBillingImportRepository,
  PostgresMonitoringProviderBillingRepository,
  PostgresMonitoringProviderBillingSourceRepository,
  PostgresMonitoringProviderCallRepository,
  PostgresMonitoringRunRepository,
  PostgresNotificationRepository,
  PostgresWorkspaceRepository,
  PostgresWorkspaceDeletionRepository,
  PostgresWorkspaceRetentionExpirationRepository,
  RandomIdGenerator,
  runPostgresMigrations,
  preparePostgresRuntime,
  S3MonitoringProviderBillingSourceStore,
  S3CaseCaptureObjectStore,
  S3LicenseSignatureArtifactStore,
  S3VaultObjectStore,
  SqsJobQueue,
  SystemClock,
} from "@artist-guild/infrastructure";

const monitoringEnabled = enabled("MONITORING_SCHEDULER_ENABLED");
const billingFetchEnabled = enabled(
  "MONITORING_BILLING_FETCH_ENABLED",
);
const licenseExpiryNotificationsEnabled = enabled(
  "LICENSE_EXPIRY_NOTIFICATIONS_ENABLED",
);
const workspaceDeletionEnabled = enabled(
  "WORKSPACE_DELETION_SCHEDULER_ENABLED",
);
const workspaceDeletionBackupProofEnabled = enabled(
  "WORKSPACE_DELETION_BACKUP_PROOF_ENABLED",
);
const workspaceRetentionExpirationEnabled = enabled(
  "WORKSPACE_RETENTION_EXPIRATION_ENABLED",
);

if (
  !monitoringEnabled &&
  !billingFetchEnabled &&
  !licenseExpiryNotificationsEnabled &&
  !workspaceDeletionEnabled &&
  !workspaceDeletionBackupProofEnabled &&
  !workspaceRetentionExpirationEnabled
) {
  process.stdout.write(
    `${JSON.stringify({
      event: "scheduler_disabled",
      reason:
        "monitoring, billing fetch, license expiry, workspace deletion, backup proof, and retention expiration schedulers are disabled",
    })}\n`,
  );
} else {
  await startScheduler();
}

async function startScheduler(): Promise<void> {
  const databaseUrl = requiredEnvironment("DATABASE_URL");
  const tickIntervalMs = positiveInteger(
    process.env.SCHEDULER_INTERVAL_MS,
    60_000,
  );
  const pool = createPostgresPool({
    connectionString: databaseUrl,
    maxConnections: 2,
  });
  await preparePostgresRuntime(pool, runPostgresMigrations, {
    ...(process.env.DATABASE_EXPECTED_RUNTIME_ROLE?.trim()
      ? { expectedRole: process.env.DATABASE_EXPECTED_RUNTIME_ROLE }
      : {}),
    ...(process.env.NODE_ENV ? { nodeEnv: process.env.NODE_ENV } : {}),
    runMigrations:
      process.env.RUN_DATABASE_MIGRATIONS === "true" ||
      process.env.NODE_ENV !== "production",
    verifyRole:
      process.env.VERIFY_DATABASE_RUNTIME_ROLE === "true",
  });

  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };
  const queue = monitoringEnabled
    ? new SqsJobQueue(requiredEnvironment("JOB_QUEUE_URL"), {
        ...(process.env.AWS_REGION
          ? { region: process.env.AWS_REGION }
          : {}),
        ...(process.env.JOB_SQS_ENDPOINT
          ? { endpoint: process.env.JOB_SQS_ENDPOINT }
          : {}),
      })
    : undefined;
  const monitoringService = queue
    ? new MonitoringSchedulerService(
        new PostgresMonitoringRunRepository(pool),
        queue,
        process.env.MONITORING_PROVIDER_ID ??
          "google-cloud-vision-web-v1",
        dependencies,
        {
          batchSize: positiveInteger(
            process.env.MONITORING_SCHEDULER_BATCH_SIZE,
            100,
          ),
          failureRetryDelayMs: positiveInteger(
            process.env.MONITORING_FAILURE_RETRY_DELAY_MS,
            15 * 60_000,
          ),
          intervalMs: positiveInteger(
            process.env.MONITORING_INTERVAL_MS,
            24 * 60 * 60_000,
          ),
          runningLeaseMs: positiveInteger(
            process.env.MONITORING_RUN_LEASE_DURATION_MS,
            5 * 60_000,
          ),
        },
      )
    : undefined;
  const notificationService = licenseExpiryNotificationsEnabled
    ? new LicenseExpirationNotificationSchedulerService(
        new PostgresNotificationRepository(pool),
        dependencies,
        {
          batchSize: positiveInteger(
            process.env.LICENSE_EXPIRY_NOTIFICATION_BATCH_SIZE,
            100,
          ),
        },
      )
    : undefined;
  const billingFetchService = billingFetchEnabled
    ? createBillingFetchScheduler(pool, dependencies)
    : undefined;
  const workspaceDeletionService = workspaceDeletionEnabled
    ? createWorkspaceDeletionScheduler(pool, dependencies)
    : undefined;
  if (
    process.env.NODE_ENV === "production" &&
    workspaceDeletionEnabled &&
    !workspaceDeletionBackupProofEnabled
  ) {
    throw new Error(
      "운영 작업공간 삭제에는 WORKSPACE_DELETION_BACKUP_PROOF_ENABLED=true가 필요합니다.",
    );
  }
  const workspaceDeletionBackupProofService =
    workspaceDeletionBackupProofEnabled
      ? createWorkspaceDeletionBackupProofScheduler(pool, dependencies)
      : undefined;
  const workspaceRetentionExpirationService =
    workspaceRetentionExpirationEnabled
      ? createWorkspaceRetentionExpirationScheduler(pool, dependencies)
      : undefined;
  let timer: NodeJS.Timeout | undefined;
  let shuttingDown = false;

  const schedule = (delayMs: number): void => {
    timer = setTimeout(() => void tick(), delayMs);
  };
  const tick = async (): Promise<void> => {
    try {
      const monitoring = monitoringService
        ? await monitoringService.tick()
        : undefined;
      const licenseExpiryNotifications = notificationService
        ? await notificationService.tick()
        : undefined;
      const billingFetch = billingFetchService
        ? await billingFetchService.tick()
        : undefined;
      const workspaceDeletion = workspaceDeletionService
        ? await workspaceDeletionService.tick()
        : undefined;
      const workspaceDeletionBackupProof =
        workspaceDeletionBackupProofService
          ? await workspaceDeletionBackupProofService.tick()
          : undefined;
      const workspaceRetentionExpiration =
        workspaceRetentionExpirationService
          ? await workspaceRetentionExpirationService.tick()
          : undefined;
      const output = `${JSON.stringify({
        event: "scheduler_tick",
        ...(billingFetch ? { billingFetch } : {}),
        ...(monitoring ? { monitoring } : {}),
        ...(licenseExpiryNotifications
          ? { licenseExpiryNotifications }
          : {}),
        ...(workspaceDeletion ? { workspaceDeletion } : {}),
        ...(workspaceDeletionBackupProof
          ? { workspaceDeletionBackupProof }
          : {}),
        ...(workspaceRetentionExpiration
          ? { workspaceRetentionExpiration }
          : {}),
      })}\n`;
      if (
        (billingFetch?.failed ?? 0) > 0 ||
        (monitoring?.failed ?? 0) > 0 ||
        (licenseExpiryNotifications?.failed ?? 0) > 0 ||
        (workspaceDeletion?.failed ?? 0) > 0 ||
        (workspaceDeletionBackupProof?.failed ?? 0) > 0 ||
        (workspaceRetentionExpiration?.failed ?? 0) > 0
      ) {
        process.stderr.write(output);
      } else {
        process.stdout.write(output);
      }
    } catch (error) {
      process.stderr.write(
        `${JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
          event: "scheduler_tick_failed",
        })}\n`,
      );
    } finally {
      if (!shuttingDown) schedule(tickIntervalMs);
    }
  };
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (timer) clearTimeout(timer);
    queue?.close();
    await pool.end();
    process.stdout.write(
      `${JSON.stringify({ event: "scheduler_stopped", signal })}\n`,
    );
  };

  process.stdout.write(
    `${JSON.stringify({
      billingFetchEnabled,
      event: "scheduler_ready",
      licenseExpiryNotificationsEnabled,
      monitoringEnabled,
      workspaceDeletionEnabled,
      workspaceDeletionBackupProofEnabled,
      workspaceRetentionExpirationEnabled,
      ...(monitoringService
        ? {
            monitoringIntervalMs: positiveInteger(
              process.env.MONITORING_INTERVAL_MS,
              24 * 60 * 60_000,
            ),
            provider: monitoringService.providerId,
          }
        : {}),
      ...(billingFetchService
        ? {
            billingFetchBatchSize: positiveInteger(
              process.env.MONITORING_BILLING_FETCH_BATCH_SIZE,
              100,
            ),
            billingFetchMode: "configured_targets",
          }
        : {}),
      ...(workspaceDeletionService
        ? {
            workspaceDeletionBatchSize: positiveInteger(
              process.env.WORKSPACE_DELETION_BATCH_SIZE,
              20,
            ),
          }
        : {}),
      ...(workspaceDeletionBackupProofService
        ? {
            workspaceDeletionBackupProofBatchSize: positiveInteger(
              process.env.WORKSPACE_DELETION_BACKUP_PROOF_BATCH_SIZE,
              20,
            ),
          }
        : {}),
      ...(workspaceRetentionExpirationService
        ? {
            workspaceRetentionExpirationBatchSize: positiveInteger(
              process.env.WORKSPACE_RETENTION_EXPIRATION_BATCH_SIZE,
              20,
            ),
            workspaceRetentionPolicyVersion: requiredEnvironment(
              "WORKSPACE_RETENTION_EXPIRATION_POLICY_VERSION",
            ),
          }
        : {}),
      tickIntervalMs,
    })}\n`,
  );
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  schedule(0);
}

function createWorkspaceRetentionExpirationScheduler(
  pool: ReturnType<typeof createPostgresPool>,
  dependencies: {
    clock: SystemClock;
    ids: RandomIdGenerator;
  },
): WorkspaceRetentionExpirationSchedulerService {
  const repository = new PostgresWorkspaceRetentionExpirationRepository(pool);
  const service = new WorkspaceRetentionExpirationService(
    repository,
    {
      case_capture: new S3CaseCaptureObjectStore(
        requiredEnvironment("CASE_CAPTURE_BUCKET"),
        {
          ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
          ...(process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER
            ? { expectedBucketOwner: process.env.CASE_CAPTURE_EXPECTED_BUCKET_OWNER }
            : {}),
          ...(process.env.CASE_CAPTURE_S3_ENDPOINT
            ? { endpoint: process.env.CASE_CAPTURE_S3_ENDPOINT }
            : {}),
          ...(process.env.CASE_CAPTURE_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        },
      ),
      case_evidence: new S3VaultObjectStore(
        requiredEnvironment("CASE_EVIDENCE_BUCKET"),
        {
          ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
          ...(process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER
            ? { expectedBucketOwner: process.env.CASE_EVIDENCE_EXPECTED_BUCKET_OWNER }
            : {}),
          ...(process.env.CASE_EVIDENCE_S3_ENDPOINT
            ? { endpoint: process.env.CASE_EVIDENCE_S3_ENDPOINT }
            : {}),
          ...(process.env.CASE_EVIDENCE_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        },
      ),
      license_signature_artifact: new S3LicenseSignatureArtifactStore(
        requiredEnvironment("LICENSE_SIGNATURE_ARTIFACT_BUCKET"),
        {
          ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
          ...(process.env.LICENSE_SIGNATURE_ARTIFACT_EXPECTED_BUCKET_OWNER
            ? {
                expectedBucketOwner:
                  process.env.LICENSE_SIGNATURE_ARTIFACT_EXPECTED_BUCKET_OWNER,
              }
            : {}),
          ...(process.env.LICENSE_SIGNATURE_ARTIFACT_S3_ENDPOINT
            ? { endpoint: process.env.LICENSE_SIGNATURE_ARTIFACT_S3_ENDPOINT }
            : {}),
          ...(process.env.LICENSE_SIGNATURE_ARTIFACT_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        },
      ),
      vault_public: new S3VaultObjectStore(
        requiredEnvironment("VAULT_PUBLIC_BUCKET"),
        vaultDeletionStoreOptions(),
      ),
      vault_source: new S3VaultObjectStore(
        requiredEnvironment("VAULT_SOURCE_BUCKET"),
        vaultDeletionStoreOptions(),
      ),
    },
    dependencies,
  );
  return new WorkspaceRetentionExpirationSchedulerService(
    repository,
    service,
    {
      activeLicenseRetentionDays: requiredPositiveInteger(
        "WORKSPACE_RETENTION_ACTIVE_LICENSE_DAYS",
      ),
      evidencePackageRetentionDays: requiredPositiveInteger(
        "WORKSPACE_RETENTION_EVIDENCE_PACKAGE_DAYS",
      ),
      licenseDocumentRetentionDays: requiredPositiveInteger(
        "WORKSPACE_RETENTION_LICENSE_DOCUMENT_DAYS",
      ),
      version: requiredEnvironment("WORKSPACE_RETENTION_EXPIRATION_POLICY_VERSION"),
    },
    dependencies,
    {
      batchSize: positiveInteger(
        process.env.WORKSPACE_RETENTION_EXPIRATION_BATCH_SIZE,
        20,
      ),
      failureRetryDelayMs: positiveInteger(
        process.env.WORKSPACE_RETENTION_EXPIRATION_FAILURE_RETRY_DELAY_MS,
        60 * 60_000,
      ),
      leaseMs: positiveInteger(
        process.env.WORKSPACE_RETENTION_EXPIRATION_LEASE_MS,
        60 * 60_000,
      ),
      ...(process.env.WORKSPACE_RETENTION_EXPIRATION_WORKER_ID?.trim()
        ? { workerId: process.env.WORKSPACE_RETENTION_EXPIRATION_WORKER_ID }
        : {}),
    },
  );
}

function createWorkspaceDeletionBackupProofScheduler(
  pool: ReturnType<typeof createPostgresPool>,
  dependencies: {
    clock: SystemClock;
    ids: RandomIdGenerator;
  },
): WorkspaceDeletionBackupProofSchedulerService {
  const repository = new PostgresWorkspaceDeletionRepository(pool);
  const verifier = new AwsBackupRecoveryPointVerifier(
    commaSeparatedValues(
      requiredEnvironment("WORKSPACE_DELETION_BACKUP_VAULT_NAMES"),
    ),
    {
      clock: dependencies.clock,
      ...(process.env.AWS_REGION
        ? { region: process.env.AWS_REGION }
        : {}),
      ...(process.env.WORKSPACE_DELETION_BACKUP_ENDPOINT
        ? { endpoint: process.env.WORKSPACE_DELETION_BACKUP_ENDPOINT }
        : {}),
      resourceArns: commaSeparatedValues(
        process.env.WORKSPACE_DELETION_BACKUP_RESOURCE_ARNS,
      ),
    },
  );
  const service = new WorkspaceDeletionBackupProofService(
    repository,
    verifier,
    dependencies,
  );
  return new WorkspaceDeletionBackupProofSchedulerService(
    repository,
    service,
    dependencies,
    {
      batchSize: positiveInteger(
        process.env.WORKSPACE_DELETION_BACKUP_PROOF_BATCH_SIZE,
        20,
      ),
      leaseMs: positiveInteger(
        process.env.WORKSPACE_DELETION_BACKUP_PROOF_LEASE_MS,
        15 * 60_000,
      ),
      retryDelayMs: positiveInteger(
        process.env.WORKSPACE_DELETION_BACKUP_PROOF_RETRY_DELAY_MS,
        60 * 60_000,
      ),
      ...(process.env.WORKSPACE_DELETION_BACKUP_PROOF_WORKER_ID?.trim()
        ? { workerId: process.env.WORKSPACE_DELETION_BACKUP_PROOF_WORKER_ID }
        : {}),
    },
  );
}

function createWorkspaceDeletionScheduler(
  pool: ReturnType<typeof createPostgresPool>,
  dependencies: {
    clock: SystemClock;
    ids: RandomIdGenerator;
  },
): WorkspaceDeletionSchedulerService {
  const workspaces = new PostgresWorkspaceRepository(pool);
  const requests = new PostgresWorkspaceDeletionRepository(pool);
  const executor = new WorkspaceDeletionService(
    workspaces,
    requests,
    {
      case_capture: new S3CaseCaptureObjectStore(
        requiredEnvironment("CASE_CAPTURE_BUCKET"),
        {
          ...(process.env.AWS_REGION
            ? { region: process.env.AWS_REGION }
            : {}),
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
        },
      ),
      case_evidence: new S3VaultObjectStore(
        requiredEnvironment("CASE_EVIDENCE_BUCKET"),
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
          ...(process.env.CASE_EVIDENCE_S3_ENDPOINT
            ? { endpoint: process.env.CASE_EVIDENCE_S3_ENDPOINT }
            : {}),
          ...(process.env.CASE_EVIDENCE_S3_FORCE_PATH_STYLE === "true"
            ? { forcePathStyle: true }
            : {}),
        },
      ),
      monitoring_billing_source:
        new S3MonitoringProviderBillingSourceStore(
          requiredEnvironment("MONITORING_BILLING_SOURCE_BUCKET"),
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
            ...(process.env
              .MONITORING_BILLING_SOURCE_S3_FORCE_PATH_STYLE === "true"
              ? { forcePathStyle: true }
              : {}),
          },
        ),
      vault_public: new S3VaultObjectStore(
        requiredEnvironment("VAULT_PUBLIC_BUCKET"),
        vaultDeletionStoreOptions(),
      ),
      vault_source: new S3VaultObjectStore(
        requiredEnvironment("VAULT_SOURCE_BUCKET"),
        vaultDeletionStoreOptions(),
      ),
    },
    dependencies,
  );
  return new WorkspaceDeletionSchedulerService(
    requests,
    executor,
    dependencies,
    {
      batchSize: positiveInteger(
        process.env.WORKSPACE_DELETION_BATCH_SIZE,
        20,
      ),
      failureRetryDelayMs: positiveInteger(
        process.env.WORKSPACE_DELETION_FAILURE_RETRY_DELAY_MS,
        15 * 60_000,
      ),
      leaseMs: positiveInteger(
        process.env.WORKSPACE_DELETION_LEASE_MS,
        60 * 60_000,
      ),
      ...(process.env.WORKSPACE_DELETION_WORKER_ID?.trim()
        ? { workerId: process.env.WORKSPACE_DELETION_WORKER_ID }
        : {}),
    },
  );
}

function vaultDeletionStoreOptions() {
  return {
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
  };
}

function createBillingFetchScheduler(
  pool: ReturnType<typeof createPostgresPool>,
  dependencies: {
    clock: SystemClock;
    ids: RandomIdGenerator;
  },
): MonitoringProviderBillingMultiTargetSchedulerService {
  const maximumSourceBytes = positiveInteger(
    process.env.MONITORING_BILLING_FETCH_MAX_SOURCE_BYTES,
    10 * 1024 * 1024,
  );
  const imports = new MonitoringProviderBillingImportService(
    new PostgresMonitoringProviderCallRepository(pool),
    new PostgresMonitoringProviderBillingRepository(pool),
    new PostgresMonitoringProviderBillingImportRepository(pool),
    dependencies,
  );
  const repository =
    new PostgresMonitoringProviderBillingFetchRepository(pool);
  const executor =
    new ConfiguredMonitoringProviderBillingFetchTargetExecutor(
      imports,
      new S3MonitoringProviderBillingSourceStore(
        requiredEnvironment("MONITORING_BILLING_SOURCE_BUCKET"),
        {
          ...(process.env.AWS_REGION
            ? { region: process.env.AWS_REGION }
            : {}),
          ...(process.env.MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER
            ? {
                expectedBucketOwner:
                  process.env.MONITORING_BILLING_SOURCE_EXPECTED_BUCKET_OWNER,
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
          ...(process.env.MONITORING_BILLING_SOURCE_KMS_KEY_ID
            ? {
                kmsKeyId:
                  process.env.MONITORING_BILLING_SOURCE_KMS_KEY_ID,
              }
            : {}),
        },
      ),
      new PostgresMonitoringProviderBillingSourceRepository(pool),
      new PostgresWorkspaceRepository(pool),
      dependencies,
      new EnvironmentMonitoringProviderBillingSecretResolver(),
      {
        allowedEndpointHosts: commaSeparatedValues(
          process.env.MONITORING_BILLING_FETCH_ALLOWED_HOSTS,
        ),
        maximumResponseBytes: positiveInteger(
          process.env.MONITORING_BILLING_FETCH_MAX_RESPONSE_BYTES,
          Math.ceil(maximumSourceBytes * 4 / 3) + 1024 * 1024,
        ),
        maximumSourceBytes,
        requireAuthToken: process.env.NODE_ENV === "production",
        requireEndpointAllowlist:
          process.env.NODE_ENV === "production",
        requireHttps: process.env.NODE_ENV === "production",
        ...(process.env.MONITORING_BILLING_FETCH_SYSTEM_SUBJECT?.trim()
          ? {
              systemSubject:
                process.env.MONITORING_BILLING_FETCH_SYSTEM_SUBJECT,
            }
          : {}),
        timeoutMs: positiveInteger(
          process.env.MONITORING_BILLING_FETCH_TIMEOUT_MS,
          30_000,
        ),
      },
    );

  return new MonitoringProviderBillingMultiTargetSchedulerService(
    repository,
    executor,
    dependencies,
    {
      batchSize: positiveInteger(
        process.env.MONITORING_BILLING_FETCH_BATCH_SIZE,
        100,
      ),
      failureRetryDelayMs: positiveInteger(
        process.env.MONITORING_BILLING_FETCH_FAILURE_RETRY_DELAY_MS,
        15 * 60_000,
      ),
      runningLeaseMs: positiveInteger(
        process.env.MONITORING_BILLING_FETCH_RUNNING_LEASE_MS,
        5 * 60_000,
      ),
    },
  );
}

function commaSeparatedValues(value: string | undefined): string[] {
  return value
    ? value.split(",").map((item) => item.trim()).filter(Boolean)
    : [];
}

function enabled(name: string): boolean {
  return process.env[name]?.trim().toLowerCase() === "true";
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} 환경 변수가 필요합니다.`);
  return value;
}

function requiredPositiveInteger(name: string): number {
  const value = requiredEnvironment(name);
  if (!/^\d+$/u.test(value)) throw new Error(`${name} 값이 올바르지 않습니다.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 36_500) {
    throw new Error(`${name} 값은 1~36500이어야 합니다.`);
  }
  return parsed;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
