import {
  LicenseExpirationNotificationSchedulerService,
  MonitoringProviderBillingMultiTargetSchedulerService,
  MonitoringProviderBillingImportService,
  MonitoringSchedulerService,
} from "@artist-guild/domain";
import {
  createPostgresPool,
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
  RandomIdGenerator,
  runPostgresMigrations,
  S3MonitoringProviderBillingSourceStore,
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

if (
  !monitoringEnabled &&
  !billingFetchEnabled &&
  !licenseExpiryNotificationsEnabled
) {
  process.stdout.write(
    `${JSON.stringify({
      event: "scheduler_disabled",
      reason:
        "monitoring, billing fetch, and license expiry schedulers are disabled",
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
  await runPostgresMigrations(pool);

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
      const output = `${JSON.stringify({
        event: "scheduler_tick",
        ...(billingFetch ? { billingFetch } : {}),
        ...(monitoring ? { monitoring } : {}),
        ...(licenseExpiryNotifications
          ? { licenseExpiryNotifications }
          : {}),
      })}\n`;
      if (
        (billingFetch?.failed ?? 0) > 0 ||
        (monitoring?.failed ?? 0) > 0 ||
        (licenseExpiryNotifications?.failed ?? 0) > 0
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
      tickIntervalMs,
    })}\n`,
  );
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  schedule(0);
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

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
