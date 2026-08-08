import {
  LicenseExpirationNotificationSchedulerService,
  MonitoringSchedulerService,
} from "@artist-guild/domain";
import {
  createPostgresPool,
  PostgresMonitoringRunRepository,
  PostgresNotificationRepository,
  RandomIdGenerator,
  runPostgresMigrations,
  SqsJobQueue,
  SystemClock,
} from "@artist-guild/infrastructure";

const monitoringEnabled = enabled("MONITORING_SCHEDULER_ENABLED");
const licenseExpiryNotificationsEnabled = enabled(
  "LICENSE_EXPIRY_NOTIFICATIONS_ENABLED",
);

if (!monitoringEnabled && !licenseExpiryNotificationsEnabled) {
  process.stdout.write(
    `${JSON.stringify({
      event: "scheduler_disabled",
      reason:
        "MONITORING_SCHEDULER_ENABLED and LICENSE_EXPIRY_NOTIFICATIONS_ENABLED are not true",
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
      const output = `${JSON.stringify({
        event: "scheduler_tick",
        ...(monitoring ? { monitoring } : {}),
        ...(licenseExpiryNotifications
          ? { licenseExpiryNotifications }
          : {}),
      })}\n`;
      if (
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
      tickIntervalMs,
    })}\n`,
  );
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  schedule(0);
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
