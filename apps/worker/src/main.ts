import {
  IdempotentEventConsumer,
  OutboxDispatcher,
  type OutboxEvent,
  type OutboxPublisher,
} from "@artist-guild/domain";
import {
  createPostgresPool,
  PostgresInboxRepository,
  PostgresOutboxRepository,
  runPostgresMigrations,
  SystemClock,
} from "@artist-guild/infrastructure";
import { SqsOutboxConsumer } from "@artist-guild/infrastructure/aws/sqs-outbox-consumer";
import { SqsOutboxPublisher } from "@artist-guild/infrastructure/aws/sqs-outbox-publisher";

import { handleMonitorWork } from "./handlers/monitor-work.js";
import { JsonLineOutboxPublisher } from "./outbox-publisher.js";
import { WorkerRuntime } from "./runtime.js";

const pollIntervalMs = positiveInteger(
  process.env.WORKER_POLL_INTERVAL_MS,
  1_000,
);
const runtime = new WorkerRuntime();
runtime.register("monitor.work.requested", handleMonitorWork);
const databaseUrl = process.env.DATABASE_URL;
const inboxQueueUrl = process.env.INBOX_QUEUE_URL;
const outboxPublisherName = process.env.OUTBOX_QUEUE_URL
  ? "sqs"
  : "json-lines";
const workerId =
  process.env.OUTBOX_WORKER_ID ?? `worker-${process.pid}`;
let pool: ReturnType<typeof createPostgresPool> | undefined;
let inboxPollingTimer: NodeJS.Timeout | undefined;
let outboxPollingTimer: NodeJS.Timeout | undefined;
let heartbeat: NodeJS.Timeout | undefined;
let shuttingDown = false;

const dispatcher = databaseUrl
  ? await createDispatcher(databaseUrl)
  : undefined;
const inboxConsumer =
  pool && inboxQueueUrl
    ? createInboxConsumer(pool, inboxQueueUrl)
    : undefined;

process.stdout.write(
  `${JSON.stringify({
    event: "worker_ready",
    handlers: ["monitor.work.requested"],
    inboxEnabled: Boolean(inboxConsumer),
    outboxEnabled: Boolean(dispatcher),
    outboxPublisher: dispatcher ? outboxPublisherName : "disabled",
    pollIntervalMs,
  })}\n`,
);

if (dispatcher) {
  scheduleOutboxPoll(dispatcher, 0);
}

if (inboxConsumer) {
  scheduleInboxPoll(inboxConsumer, 0);
}

heartbeat = setInterval(() => {
  process.stdout.write(
    `${JSON.stringify({ event: "worker_heartbeat", timestamp: new Date().toISOString() })}\n`,
  );
}, Math.max(pollIntervalMs * 30, 30_000));

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

async function createDispatcher(
  connectionString: string,
): Promise<OutboxDispatcher> {
  pool = createPostgresPool({
    connectionString,
    maxConnections: 2,
  });
  await runPostgresMigrations(pool);

  return new OutboxDispatcher(
    new PostgresOutboxRepository(pool),
    createOutboxPublisher(),
    new SystemClock(),
    workerId,
    {
      batchSize: positiveInteger(
        process.env.OUTBOX_BATCH_SIZE,
        50,
      ),
      leaseDurationMs: positiveInteger(
        process.env.OUTBOX_LEASE_DURATION_MS,
        30_000,
      ),
      maxRetryDelayMs: positiveInteger(
        process.env.OUTBOX_MAX_RETRY_DELAY_MS,
        15 * 60_000,
      ),
      retryBaseDelayMs: positiveInteger(
        process.env.OUTBOX_RETRY_BASE_DELAY_MS,
        1_000,
      ),
    },
  );
}

function createInboxConsumer(
  databasePool: ReturnType<typeof createPostgresPool>,
  queueUrl: string,
): SqsOutboxConsumer {
  const processor = new IdempotentEventConsumer(
    new PostgresInboxRepository(databasePool),
    handleIntegrationEvent,
    new SystemClock(),
    process.env.INBOX_CONSUMER_NAME ?? "artist-guild-worker",
    `${workerId}-inbox`,
    {
      leaseDurationMs: positiveInteger(
        process.env.INBOX_LEASE_DURATION_MS,
        60_000,
      ),
    },
  );

  return new SqsOutboxConsumer(queueUrl, processor, {
    ...(process.env.AWS_REGION
      ? { region: process.env.AWS_REGION }
      : {}),
    ...(process.env.INBOX_SQS_ENDPOINT
      ? { endpoint: process.env.INBOX_SQS_ENDPOINT }
      : {}),
    maxMessages: integerInRange(
      process.env.INBOX_MAX_MESSAGES,
      10,
      1,
      10,
    ),
    onError: (error, message) => {
      process.stderr.write(
        `${JSON.stringify({
          error:
            error instanceof Error ? error.message : String(error),
          event: "inbox_message_failed",
          messageId: message.messageId,
        })}\n`,
      );
    },
    waitTimeSeconds: integerInRange(
      process.env.INBOX_WAIT_TIME_SECONDS,
      20,
      0,
      20,
    ),
  });
}

async function handleIntegrationEvent(
  event: OutboxEvent,
): Promise<void> {
  process.stdout.write(
    `${JSON.stringify({
      event: "integration_event_handled",
      message: event,
    })}\n`,
  );
}

function createOutboxPublisher(): OutboxPublisher {
  const queueUrl = process.env.OUTBOX_QUEUE_URL;

  if (!queueUrl) {
    return new JsonLineOutboxPublisher();
  }

  return new SqsOutboxPublisher(queueUrl, {
    ...(process.env.AWS_REGION
      ? { region: process.env.AWS_REGION }
      : {}),
    ...(process.env.OUTBOX_SQS_ENDPOINT
      ? { endpoint: process.env.OUTBOX_SQS_ENDPOINT }
      : {}),
  });
}

function scheduleOutboxPoll(
  outboxDispatcher: OutboxDispatcher,
  delayMs: number,
): void {
  outboxPollingTimer = setTimeout(
    () => void pollOutbox(outboxDispatcher),
    delayMs,
  );
}

function scheduleInboxPoll(
  consumer: SqsOutboxConsumer,
  delayMs: number,
): void {
  inboxPollingTimer = setTimeout(
    () => void pollInbox(consumer),
    delayMs,
  );
}

async function pollInbox(
  consumer: SqsOutboxConsumer,
): Promise<void> {
  try {
    const result = await consumer.poll();

    if (result.received > 0) {
      process.stdout.write(
        `${JSON.stringify({
          event: "inbox_batch_consumed",
          ...result,
        })}\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "inbox_poll_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) {
      scheduleInboxPoll(consumer, pollIntervalMs);
    }
  }
}

async function pollOutbox(
  outboxDispatcher: OutboxDispatcher,
): Promise<void> {
  try {
    const result = await outboxDispatcher.dispatchBatch();

    if (result.claimed > 0) {
      process.stdout.write(
        `${JSON.stringify({
          event: "outbox_batch_dispatched",
          ...result,
        })}\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "outbox_poll_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) {
      scheduleOutboxPoll(outboxDispatcher, pollIntervalMs);
    }
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  if (outboxPollingTimer) {
    clearTimeout(outboxPollingTimer);
  }

  if (inboxPollingTimer) {
    clearTimeout(inboxPollingTimer);
  }

  if (heartbeat) {
    clearInterval(heartbeat);
  }

  inboxConsumer?.close();
  await pool?.end();
  process.stdout.write(
    `${JSON.stringify({ event: "worker_stopped", signal })}\n`,
  );
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function integerInRange(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) &&
    parsed >= minimum &&
    parsed <= maximum
    ? parsed
    : fallback;
}
