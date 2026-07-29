import { MonitoringSchedulerService } from "@artist-guild/domain";
import {
  createPostgresPool,
  PostgresMonitoringRunRepository,
  RandomIdGenerator,
  runPostgresMigrations,
  SqsJobQueue,
  SystemClock,
} from "@artist-guild/infrastructure";

const enabled =
  process.env.MONITORING_SCHEDULER_ENABLED
    ?.trim()
    .toLowerCase() === "true";

if (!enabled) {
  process.stdout.write(
    `${JSON.stringify({
      event: "scheduler_disabled",
      reason: "MONITORING_SCHEDULER_ENABLED is not true",
    })}\n`,
  );
} else {
  await startScheduler();
}

async function startScheduler(): Promise<void> {
  const databaseUrl = requiredEnvironment("DATABASE_URL");
  const queueUrl = requiredEnvironment("JOB_QUEUE_URL");
  const tickIntervalMs = positiveInteger(
    process.env.SCHEDULER_INTERVAL_MS,
    60_000,
  );
  const pool = createPostgresPool({
    connectionString: databaseUrl,
    maxConnections: 2,
  });

  await runPostgresMigrations(pool);
  const queue = new SqsJobQueue(queueUrl, {
    ...(process.env.AWS_REGION
      ? { region: process.env.AWS_REGION }
      : {}),
    ...(process.env.JOB_SQS_ENDPOINT
      ? { endpoint: process.env.JOB_SQS_ENDPOINT }
      : {}),
  });
  const service = new MonitoringSchedulerService(
    new PostgresMonitoringRunRepository(pool),
    queue,
    process.env.MONITORING_PROVIDER_ID ??
      "google-cloud-vision-web-v1",
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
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
  );
  let timer: NodeJS.Timeout | undefined;
  let shuttingDown = false;

  const schedule = (delayMs: number): void => {
    timer = setTimeout(() => void tick(), delayMs);
  };
  const tick = async (): Promise<void> => {
    try {
      const result = await service.tick();
      const output = `${JSON.stringify({
        event: "scheduler_tick",
        ...result,
      })}\n`;

      if (result.failed > 0) {
        process.stderr.write(output);
      } else {
        process.stdout.write(output);
      }
    } catch (error) {
      process.stderr.write(
        `${JSON.stringify({
          error:
            error instanceof Error ? error.message : String(error),
          event: "scheduler_tick_failed",
        })}\n`,
      );
    } finally {
      if (!shuttingDown) {
        schedule(tickIntervalMs);
      }
    }
  };
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    if (timer) {
      clearTimeout(timer);
    }

    queue.close();
    await pool.end();
    process.stdout.write(
      `${JSON.stringify({ event: "scheduler_stopped", signal })}\n`,
    );
  };

  process.stdout.write(
    `${JSON.stringify({
      event: "scheduler_ready",
      monitoringIntervalMs: positiveInteger(
        process.env.MONITORING_INTERVAL_MS,
        24 * 60 * 60_000,
      ),
      provider: service.providerId,
      tickIntervalMs,
    })}\n`,
  );
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  schedule(0);
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} 환경 변수가 필요합니다.`);
  }

  return value;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : fallback;
}
