import {
  CaseCaptureService,
  CaseCaptureOperationsService,
  CaseEvidenceFormatValidationService,
  CaseEvidenceMalwareScanService,
  DetectionNotificationService,
  EventOperationsService,
  IdempotentEventConsumer,
  LicenseService,
  MeteredDetectionProvider,
  MonitoringAllowlistService,
  MonitoringAuthorizationService,
  MonitoringExecutionService,
  MonitoringService,
  NotificationEmailDeliveryService,
  OutboxDispatcher,
  VaultFormatValidationBackfill,
  VaultFormatValidationService,
  VaultMalwareScanService,
  VaultPublicationService,
  WorkMonitoringService,
  type MonitoringProviderPricingSnapshot,
  type CaseCaptureMaintenanceObjectStore,
  type OutboxEventHandler,
  type OutboxPublisher,
} from "@artist-guild/domain";
import type { VaultProcessingPayload } from "@artist-guild/contracts";
import {
  BrowserSandboxScreenshotRenderer,
  BrowserScreenshotWebCaptureProvider,
  ClamAvMalwareScanner,
  createPostgresPool,
  GoogleCloudVisionWebProvider,
  HttpNotificationEmailProvider,
  HttpApprovedLivePageCaptureProvider,
  JpegStructureValidator,
  PdfSandboxServiceValidator,
  PdfSandboxValidator,
  PostgresCaseCaptureRepository,
  PostgresCaseEvidenceAttachmentRepository,
  PostgresCaseRepository,
  PostgresInboxRepository,
  PostgresEventOperationsRepository,
  PostgresLicenseRepository,
  PostgresDetectionRepository,
  PostgresMonitoringAllowlistRepository,
  PostgresMonitoringProviderCallRepository,
  PostgresMonitoringRunRepository,
  PostgresNotificationRepository,
  PostgresOutboxRepository,
  PostgresVaultFileRepository,
  PostgresVaultFormatValidationBackfillRepository,
  PostgresWorkRepository,
  PostgresWorkspaceRepository,
  PngStructureValidator,
  PsdStructureValidator,
  PublicHttpWebCaptureProvider,
  RandomIdGenerator,
  EnvironmentAndAwsRuntimeSecretResolver,
  runPostgresMigrations,
  preparePostgresRuntime,
  S3CaseCaptureObjectStore,
  S3VaultObjectStore,
  SqsJobConsumer,
  SystemClock,
  TiffStructureValidator,
  WebpStructureValidator,
} from "@artist-guild/infrastructure";
import { SqsOutboxConsumer } from "@artist-guild/infrastructure/aws/sqs-outbox-consumer";
import { SqsOutboxPublisher } from "@artist-guild/infrastructure/aws/sqs-outbox-publisher";

import { createMonitorWorkHandler } from "./handlers/monitor-work.js";
import { createIntegrationEventHandler } from "./integration-event-handler.js";
import { JsonLineOutboxPublisher } from "./outbox-publisher.js";
import { WorkerRuntime } from "./runtime.js";
import { createVaultDerivativeTransformer } from "./vault-derivative-transformer-factory.js";

const pollIntervalMs = positiveInteger(
  process.env.WORKER_POLL_INTERVAL_MS,
  1_000,
);
const runtime = new WorkerRuntime();
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl && process.env.NODE_ENV === "production") {
  throw new Error("운영 Worker에는 DATABASE_URL 설정이 필요합니다.");
}
const inboxQueueUrl = process.env.INBOX_QUEUE_URL;
const jobQueueUrl = process.env.JOB_QUEUE_URL;
const outboxPublisherName = process.env.OUTBOX_QUEUE_URL
  ? "sqs"
  : "json-lines";
const workerId =
  process.env.OUTBOX_WORKER_ID ?? `worker-${process.pid}`;
const consumerName =
  process.env.INBOX_CONSUMER_NAME ?? "artist-guild-worker";
let pool: ReturnType<typeof createPostgresPool> | undefined;
let inboxPollingTimer: NodeJS.Timeout | undefined;
let jobPollingTimer: NodeJS.Timeout | undefined;
let outboxPollingTimer: NodeJS.Timeout | undefined;
let notificationEmailPollingTimer: NodeJS.Timeout | undefined;
let vaultFormatBackfillPollingTimer:
  | NodeJS.Timeout
  | undefined;
let vaultPublicationBackfillPollingTimer:
  | NodeJS.Timeout
  | undefined;
let heartbeat: NodeJS.Timeout | undefined;
let eventRetentionTimer: NodeJS.Timeout | undefined;
let caseCaptureCleanupTimer: NodeJS.Timeout | undefined;
let shuttingDown = false;

const dispatcher = databaseUrl
  ? await createDispatcher(databaseUrl)
  : undefined;
const eventRetentionService =
  pool && process.env.EVENT_RETENTION_ENABLED !== "false"
    ? new EventOperationsService(
        new PostgresEventOperationsRepository(pool),
        undefined,
        { clock: new SystemClock(), ids: new RandomIdGenerator() },
        {
          inboxRetentionMs: positiveInteger(process.env.INBOX_RETENTION_MS, 90 * 86_400_000),
          maximumPruneBatch: positiveInteger(process.env.EVENT_RETENTION_BATCH_SIZE, 1_000),
          outboxRetentionMs: positiveInteger(process.env.OUTBOX_RETENTION_MS, 2_555 * 86_400_000),
        },
      )
    : undefined;
const vaultScanService = pool
  ? createVaultMalwareScanService(pool)
  : undefined;
const vaultFormatValidationService = pool
  ? createVaultFormatValidationService(pool)
  : undefined;
const vaultPublicationService = pool
  ? createVaultPublicationService(pool)
  : undefined;
const caseCaptureObjectStore = createCaseCaptureObjectStore();
const caseCaptureService = pool && caseCaptureObjectStore
  ? createCaseCaptureService(pool, caseCaptureObjectStore)
  : undefined;
const caseCaptureCleanupService =
  pool && caseCaptureObjectStore &&
  process.env.CASE_CAPTURE_ORPHAN_CLEANUP_ENABLED !== "false"
    ? new CaseCaptureOperationsService(
        new PostgresCaseCaptureRepository(pool),
        caseCaptureObjectStore,
        undefined,
        { clock: new SystemClock(), ids: new RandomIdGenerator() },
        {
          cleanupBatchSize: positiveInteger(
            process.env.CASE_CAPTURE_ORPHAN_CLEANUP_BATCH_SIZE,
            1_000,
          ),
          cleanupGraceMs: positiveInteger(
            process.env.CASE_CAPTURE_ORPHAN_GRACE_MS,
            86_400_000,
          ),
        },
      )
    : undefined;
const caseEvidenceMalwareScanService = pool
  ? createCaseEvidenceMalwareScanService(pool)
  : undefined;
const caseEvidenceFormatValidationService = pool
  ? createCaseEvidenceFormatValidationService(pool)
  : undefined;
const monitoringExecutionService =
  createMonitoringExecutionService(pool);
const notificationEmailDeliveryService = pool
  ? createNotificationEmailDeliveryService(pool)
  : undefined;
const detectionNotificationService = pool
  ? new DetectionNotificationService(
      new PostgresNotificationRepository(pool),
      new PostgresDetectionRepository(pool),
      new PostgresWorkRepository(pool),
      new PostgresWorkspaceRepository(pool),
      { clock: new SystemClock(), ids: new RandomIdGenerator() },
    )
  : undefined;
runtime.register(
  "monitor.work.requested",
  monitoringExecutionService
    ? createMonitorWorkHandler(monitoringExecutionService)
    : async (job) => {
        process.stdout.write(
          `${JSON.stringify({
            event: "monitor_work_skipped",
            jobId: job.id,
            reason: "provider_not_configured",
            traceId: job.traceId,
            workId: job.payload.workId,
            workspaceId: job.workspaceId,
          })}\n`,
        );
      },
);
runtime.register<VaultProcessingPayload>(
  "vault.file.processing.requested",
  async (job) => {
    const { fileId, stage } = job.payload;
    if (stage === "malware_scan") {
      if (!vaultScanService) throw new Error("Vault 악성 검사기가 구성되지 않았습니다.");
      await vaultScanService.scan(job.workspaceId, fileId); return;
    }
    if (stage === "format_validation") {
      if (!vaultFormatValidationService) throw new Error("Vault 형식 검사기가 구성되지 않았습니다.");
      await vaultFormatValidationService.validate(job.workspaceId, fileId); return;
    }
    if (stage === "publication") {
      if (!vaultPublicationService) throw new Error("Vault 공개 파생본 처리기가 구성되지 않았습니다.");
      await vaultPublicationService.publish(job.workspaceId, fileId); return;
    }
    throw new Error("지원하지 않는 Vault 처리 단계입니다.");
  },
);
const integrationEventHandler = createIntegrationEventHandler({
  log: (entry) => {
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  },
  ...(caseCaptureService ? { caseCaptureService } : {}),
  ...(caseEvidenceMalwareScanService
    ? { caseEvidenceMalwareScanService }
    : {}),
  ...(caseEvidenceFormatValidationService
    ? { caseEvidenceFormatValidationService }
    : {}),
  ...(detectionNotificationService
    ? { detectionNotificationService }
    : {}),
  ...(vaultFormatValidationService
    ? { vaultFormatValidationService }
    : {}),
  ...(vaultPublicationService
    ? { vaultPublicationService }
    : {}),
  ...(vaultScanService ? { vaultScanService } : {}),
  ...(monitoringExecutionService
    ? { monitoringExecutionService }
    : {}),
});
const integrationEventProcessor = pool
  ? createIntegrationEventProcessor(
      pool,
      integrationEventHandler,
    )
  : undefined;
const inboxConsumer =
  integrationEventProcessor && inboxQueueUrl
    ? createInboxConsumer(
        inboxQueueUrl,
        integrationEventProcessor,
      )
    : undefined;
const jobConsumer = jobQueueUrl
  ? createJobConsumer(jobQueueUrl)
  : undefined;
const vaultFormatBackfill =
  pool &&
  integrationEventProcessor &&
  vaultFormatValidationService
    ? createVaultFormatBackfill(
        pool,
        integrationEventProcessor,
      )
    : undefined;
const vaultPublicationBackfill =
  pool &&
  integrationEventProcessor &&
  vaultPublicationService
    ? createVaultPublicationBackfill(
        pool,
        integrationEventProcessor,
      )
    : undefined;

process.stdout.write(
  `${JSON.stringify({
    caseCaptureEnabled: Boolean(caseCaptureService),
    caseCaptureOrphanCleanupEnabled: Boolean(caseCaptureCleanupService),
    browserSandbox: process.env.BROWSER_SANDBOX_SERVICE_URL?.trim()
      ? "container"
      : "disabled",
    caseEvidenceFormatValidationEnabled: Boolean(
      caseEvidenceFormatValidationService,
    ),
    caseEvidenceMalwareScanEnabled: Boolean(
      caseEvidenceMalwareScanService,
    ),
    event: "worker_ready",
    handlers: ["monitor.work.requested"],
    inboxEnabled: Boolean(inboxConsumer),
    eventRetentionEnabled: Boolean(eventRetentionService),
    jobQueueEnabled: Boolean(jobConsumer),
    imageSandbox: vaultPublicationService
      ? process.env.IMAGE_SANDBOX_SERVICE_URL?.trim()
        ? "container"
        : "local-process"
      : "disabled",
    outboxEnabled: Boolean(dispatcher),
    outboxPublisher: dispatcher ? outboxPublisherName : "disabled",
    pollIntervalMs,
    monitoringProvider:
      monitoringExecutionService?.providerId ?? "disabled",
    notificationEmailEnabled: Boolean(
      notificationEmailDeliveryService,
    ),
    detectionNotificationsEnabled: Boolean(
      detectionNotificationService,
    ),
    vaultFormatBackfillEnabled: Boolean(vaultFormatBackfill),
    vaultScanEnabled: Boolean(vaultScanService),
    vaultPublicationEnabled: Boolean(vaultPublicationService),
    vaultPublicationBackfillEnabled: Boolean(
      vaultPublicationBackfill,
    ),
    pdfSandbox: vaultFormatValidationService
      ? process.env.PDF_SANDBOX_SERVICE_URL?.trim()
        ? "container"
        : "local-process"
      : "disabled",
    vaultFormatValidationEnabled: Boolean(
      vaultFormatValidationService,
    ),
  })}\n`,
);

if (dispatcher) {
  scheduleOutboxPoll(dispatcher, 0);
}

if (inboxConsumer) {
  scheduleInboxPoll(inboxConsumer, 0);
}

if (jobConsumer) {
  scheduleJobPoll(jobConsumer, 0);
}

if (notificationEmailDeliveryService) {
  scheduleNotificationEmailPoll(notificationEmailDeliveryService, 0);
}

if (vaultFormatBackfill) {
  scheduleVaultFormatBackfillPoll(vaultFormatBackfill, 0);
}

if (vaultPublicationBackfill) {
  scheduleVaultPublicationBackfillPoll(
    vaultPublicationBackfill,
    0,
  );
}

if (eventRetentionService) {
  scheduleEventRetention(eventRetentionService, positiveInteger(process.env.EVENT_RETENTION_INTERVAL_MS, 86_400_000));
}

if (caseCaptureCleanupService) {
  scheduleCaseCaptureCleanup(caseCaptureCleanupService, 0);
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

function createIntegrationEventProcessor(
  databasePool: ReturnType<typeof createPostgresPool>,
  handler: OutboxEventHandler,
): IdempotentEventConsumer {
  return new IdempotentEventConsumer(
    new PostgresInboxRepository(databasePool),
    handler,
    new SystemClock(),
    consumerName,
    `${workerId}-events`,
    {
      leaseDurationMs: positiveInteger(
        process.env.INBOX_LEASE_DURATION_MS,
        60_000,
      ),
    },
  );
}

function createInboxConsumer(
  queueUrl: string,
  processor: IdempotentEventConsumer,
): SqsOutboxConsumer {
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

function createJobConsumer(queueUrl: string): SqsJobConsumer {
  return new SqsJobConsumer(queueUrl, runtime, {
    ...(process.env.AWS_REGION
      ? { region: process.env.AWS_REGION }
      : {}),
    ...(process.env.JOB_SQS_ENDPOINT
      ? { endpoint: process.env.JOB_SQS_ENDPOINT }
      : {}),
    maxMessages: integerInRange(
      process.env.JOB_MAX_MESSAGES,
      10,
      1,
      10,
    ),
    onError: (error, message) => {
      process.stderr.write(
        `${JSON.stringify({
          error:
            error instanceof Error ? error.message : String(error),
          event: "job_message_failed",
          messageId: message.messageId,
        })}\n`,
      );
    },
    waitTimeSeconds: integerInRange(
      process.env.JOB_WAIT_TIME_SECONDS,
      20,
      0,
      20,
    ),
  });
}

function createVaultFormatBackfill(
  databasePool: ReturnType<typeof createPostgresPool>,
  processor: IdempotentEventConsumer,
): VaultFormatValidationBackfill {
  return new VaultFormatValidationBackfill(
    new PostgresVaultFormatValidationBackfillRepository(
      databasePool,
    ),
    processor,
    new SystemClock(),
    consumerName,
    {
      batchSize: positiveInteger(
        process.env.VAULT_FORMAT_BACKFILL_BATCH_SIZE,
        10,
      ),
      maxAttempts: positiveInteger(
        process.env.VAULT_FORMAT_BACKFILL_MAX_ATTEMPTS,
        5,
      ),
      onError: (error, eventId) => {
        process.stderr.write(
          `${JSON.stringify({
            error:
              error instanceof Error
                ? error.message
                : String(error),
            event: "vault_format_backfill_event_failed",
            eventId,
          })}\n`,
        );
      },
      retryDelayMs: positiveInteger(
        process.env.VAULT_FORMAT_BACKFILL_RETRY_DELAY_MS,
        30_000,
      ),
    },
  );
}

function createVaultPublicationBackfill(
  databasePool: ReturnType<typeof createPostgresPool>,
  processor: IdempotentEventConsumer,
): VaultFormatValidationBackfill {
  return new VaultFormatValidationBackfill(
    new PostgresVaultFormatValidationBackfillRepository(
      databasePool,
    ),
    processor,
    new SystemClock(),
    consumerName,
    {
      batchSize: positiveInteger(
        process.env.VAULT_PUBLICATION_BACKFILL_BATCH_SIZE,
        10,
      ),
      eventType: "vault.file.validated",
      maxAttempts: positiveInteger(
        process.env.VAULT_PUBLICATION_BACKFILL_MAX_ATTEMPTS,
        5,
      ),
      onError: (error, eventId) => {
        process.stderr.write(
          `${JSON.stringify({
            error:
              error instanceof Error
                ? error.message
                : String(error),
            event: "vault_publication_backfill_event_failed",
            eventId,
          })}\n`,
        );
      },
      retryDelayMs: positiveInteger(
        process.env.VAULT_PUBLICATION_BACKFILL_RETRY_DELAY_MS,
        30_000,
      ),
    },
  );
}

function createVaultMalwareScanService(
  databasePool: ReturnType<typeof createPostgresPool>,
): VaultMalwareScanService | undefined {
  const bucket = process.env.VAULT_SOURCE_BUCKET?.trim();
  const clamAvHost = process.env.CLAMAV_HOST?.trim();

  if (!bucket || !clamAvHost) {
    return undefined;
  }

  return new VaultMalwareScanService(
    new PostgresVaultFileRepository(databasePool),
    createVaultObjectStore(bucket),
    new ClamAvMalwareScanner({
      host: clamAvHost,
      maxStreamBytes: positiveInteger(
        process.env.CLAMAV_MAX_STREAM_BYTES,
        100 * 1024 * 1024,
      ),
      port: positiveInteger(process.env.CLAMAV_PORT, 3_310),
      timeoutMs: positiveInteger(
        process.env.CLAMAV_TIMEOUT_MS,
        120_000,
      ),
    }),
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
  );
}

function createCaseCaptureService(
  databasePool: ReturnType<typeof createPostgresPool>,
  objectStore: CaseCaptureMaintenanceObjectStore,
): CaseCaptureService {

  const snapshotProvider = new PublicHttpWebCaptureProvider({
    maxBytes: positiveInteger(
      process.env.CASE_CAPTURE_MAX_BYTES,
      10 * 1024 * 1024,
    ),
    maxRedirects: positiveInteger(
      process.env.CASE_CAPTURE_MAX_REDIRECTS,
      5,
    ),
    timeoutMs: positiveInteger(
      process.env.CASE_CAPTURE_TIMEOUT_MS,
      10_000,
    ),
  });
  const browserSandboxUrl =
    process.env.BROWSER_SANDBOX_SERVICE_URL?.trim();
  const liveCaptureServiceUrl =
    process.env.LIVE_PAGE_CAPTURE_SERVICE_URL?.trim();
  const liveCaptureSessionSecretPrefix =
    process.env.LIVE_PAGE_CAPTURE_SESSION_SECRET_PREFIX?.trim();
  if (Boolean(liveCaptureServiceUrl) !== Boolean(liveCaptureSessionSecretPrefix)) {
    throw new Error(
      "live-page capture service URL과 session secret prefix는 함께 구성해야 합니다.",
    );
  }
  if (
    browserSandboxUrl &&
    process.env.NODE_ENV === "production" &&
    !process.env.BROWSER_SANDBOX_AUTH_TOKEN?.trim()
  ) {
    throw new Error(
      "운영 Browser sandbox 연동에는 BROWSER_SANDBOX_AUTH_TOKEN이 필요합니다.",
    );
  }

  return new CaseCaptureService(
    new PostgresCaseRepository(databasePool),
    new PostgresCaseCaptureRepository(databasePool),
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
    {
      objectStore,
      ...(browserSandboxUrl
        ? {
            browserScreenshotProvider:
              new BrowserScreenshotWebCaptureProvider(
                snapshotProvider,
                new BrowserSandboxScreenshotRenderer(
                  browserSandboxUrl,
                  {
                    ...(process.env.BROWSER_SANDBOX_AUTH_TOKEN
                      ? {
                          authToken:
                            process.env.BROWSER_SANDBOX_AUTH_TOKEN,
                        }
                      : {}),
                    maxResponseBytes: positiveInteger(
                      process.env.BROWSER_SANDBOX_MAX_OUTPUT_BYTES,
                      16 * 1024 * 1024,
                    ),
                    timeoutMs: positiveInteger(
                      process.env.BROWSER_SANDBOX_SERVICE_TIMEOUT_MS,
                      45_000,
                    ),
                  },
                ),
              ),
          }
        : {}),
      ...(liveCaptureServiceUrl && liveCaptureSessionSecretPrefix
        ? {
            approvedLivePageProvider:
              new HttpApprovedLivePageCaptureProvider(
                liveCaptureServiceUrl,
                new EnvironmentAndAwsRuntimeSecretResolver({
                  ...(process.env.AWS_REGION
                    ? { region: process.env.AWS_REGION }
                    : {}),
                }),
                {
                  allowInsecureHttp: process.env.NODE_ENV !== "production",
                  ...(process.env.LIVE_PAGE_CAPTURE_SERVICE_AUTH_TOKEN
                    ? {
                        authToken:
                          process.env.LIVE_PAGE_CAPTURE_SERVICE_AUTH_TOKEN,
                      }
                    : {}),
                  maxResponseBytes: positiveInteger(
                    process.env.LIVE_PAGE_CAPTURE_MAX_OUTPUT_BYTES,
                    80 * 1024 * 1024,
                  ),
                  timeoutMs: positiveInteger(
                    process.env.LIVE_PAGE_CAPTURE_SERVICE_TIMEOUT_MS,
                    60_000,
                  ),
                },
              ),
          }
        : {}),
      provider: snapshotProvider,
    },
    undefined,
    liveCaptureSessionSecretPrefix
      ? {
          liveCaptureSecretReferencePrefix: liveCaptureSessionSecretPrefix,
          maximumLiveCaptureApprovalTtlMs: positiveInteger(
            process.env.LIVE_PAGE_CAPTURE_MAX_APPROVAL_TTL_MS,
            15 * 60_000,
          ),
        }
      : {},
  );
}

function createCaseCaptureObjectStore():
  | CaseCaptureMaintenanceObjectStore
  | undefined {
  const bucket = process.env.CASE_CAPTURE_BUCKET?.trim();
  if (!bucket) return undefined;
  return new S3CaseCaptureObjectStore(bucket, {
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
    ...(process.env.CASE_CAPTURE_KMS_KEY_ID
      ? { kmsKeyId: process.env.CASE_CAPTURE_KMS_KEY_ID }
      : {}),
  });
}

function createCaseEvidenceMalwareScanService(
  databasePool: ReturnType<typeof createPostgresPool>,
): CaseEvidenceMalwareScanService | undefined {
  const bucket = process.env.CASE_EVIDENCE_BUCKET?.trim();
  const clamAvHost = process.env.CLAMAV_HOST?.trim();
  if (!bucket || !clamAvHost) {
    return undefined;
  }
  return new CaseEvidenceMalwareScanService(
    new PostgresCaseEvidenceAttachmentRepository(databasePool),
    createCaseEvidenceObjectStore(bucket),
    new ClamAvMalwareScanner({
      host: clamAvHost,
      maxStreamBytes: positiveInteger(
        process.env.CASE_EVIDENCE_MAX_FILE_SIZE_BYTES,
        25 * 1024 * 1024,
      ),
      port: positiveInteger(process.env.CLAMAV_PORT, 3_310),
      timeoutMs: positiveInteger(
        process.env.CLAMAV_TIMEOUT_MS,
        120_000,
      ),
    }),
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
  );
}

function createCaseEvidenceFormatValidationService(
  databasePool: ReturnType<typeof createPostgresPool>,
): CaseEvidenceFormatValidationService | undefined {
  const bucket = process.env.CASE_EVIDENCE_BUCKET?.trim();
  if (!bucket) {
    return undefined;
  }
  return new CaseEvidenceFormatValidationService(
    new PostgresCaseEvidenceAttachmentRepository(databasePool),
    createCaseEvidenceObjectStore(bucket),
    [
      new JpegStructureValidator(),
      createPdfFormatValidator(),
      new PngStructureValidator(),
      new WebpStructureValidator(),
    ],
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
  );
}

function createVaultFormatValidationService(
  databasePool: ReturnType<typeof createPostgresPool>,
): VaultFormatValidationService | undefined {
  const bucket = process.env.VAULT_SOURCE_BUCKET?.trim();

  if (!bucket) {
    return undefined;
  }

  return new VaultFormatValidationService(
    new PostgresVaultFileRepository(databasePool),
    createVaultObjectStore(bucket),
    [
      new JpegStructureValidator({
        maxHeight: positiveInteger(
          process.env.JPEG_MAX_HEIGHT,
          32_768,
        ),
        maxMarkers: positiveInteger(
          process.env.JPEG_MAX_MARKERS,
          10_000,
        ),
        maxPixels: positiveInteger(
          process.env.JPEG_MAX_PIXELS,
          100_000_000,
        ),
        maxSegmentBytes: positiveInteger(
          process.env.JPEG_MAX_SEGMENT_BYTES,
          16 * 1024 * 1024,
        ),
        maxStreamBytes: positiveInteger(
          process.env.JPEG_MAX_STREAM_BYTES,
          100 * 1024 * 1024,
        ),
        maxWidth: positiveInteger(
          process.env.JPEG_MAX_WIDTH,
          32_768,
        ),
      }),
      createPdfFormatValidator(),
      new PngStructureValidator({
        maxChunkBytes: positiveInteger(
          process.env.PNG_MAX_CHUNK_BYTES,
          64 * 1024 * 1024,
        ),
        maxChunks: positiveInteger(
          process.env.PNG_MAX_CHUNKS,
          10_000,
        ),
        maxHeight: positiveInteger(
          process.env.PNG_MAX_HEIGHT,
          32_768,
        ),
        maxPixels: positiveInteger(
          process.env.PNG_MAX_PIXELS,
          100_000_000,
        ),
        maxStreamBytes: positiveInteger(
          process.env.PNG_MAX_STREAM_BYTES,
          100 * 1024 * 1024,
        ),
        maxWidth: positiveInteger(
          process.env.PNG_MAX_WIDTH,
          32_768,
        ),
      }),
      new PsdStructureValidator({
        maxColorModeBytes: positiveInteger(
          process.env.PSD_MAX_COLOR_MODE_BYTES,
          16 * 1024 * 1024,
        ),
        maxDecodedBytes: positiveInteger(
          process.env.PSD_MAX_DECODED_BYTES,
          512 * 1024 * 1024,
        ),
        maxHeight: positiveInteger(
          process.env.PSD_MAX_HEIGHT,
          30_000,
        ),
        maxLayerMaskBytes: positiveInteger(
          process.env.PSD_MAX_LAYER_MASK_BYTES,
          64 * 1024 * 1024,
        ),
        maxPixels: positiveInteger(
          process.env.PSD_MAX_PIXELS,
          100_000_000,
        ),
        maxResourceBlocks: positiveInteger(
          process.env.PSD_MAX_RESOURCE_BLOCKS,
          10_000,
        ),
        maxResourceBytes: positiveInteger(
          process.env.PSD_MAX_RESOURCE_BYTES,
          64 * 1024 * 1024,
        ),
        maxRleRows: positiveInteger(
          process.env.PSD_MAX_RLE_ROWS,
          1_000_000,
        ),
        maxStreamBytes: positiveInteger(
          process.env.PSD_MAX_STREAM_BYTES,
          100 * 1024 * 1024,
        ),
        maxWidth: positiveInteger(
          process.env.PSD_MAX_WIDTH,
          30_000,
        ),
      }),
      new TiffStructureValidator({
        maxEntryValueBytes: positiveInteger(
          process.env.TIFF_MAX_ENTRY_VALUE_BYTES,
          64 * 1024 * 1024,
        ),
        maxHeight: positiveInteger(
          process.env.TIFF_MAX_HEIGHT,
          32_768,
        ),
        maxIfdEntries: positiveInteger(
          process.env.TIFF_MAX_IFD_ENTRIES,
          4_096,
        ),
        maxIfds: positiveInteger(
          process.env.TIFF_MAX_IFDS,
          64,
        ),
        maxPixels: positiveInteger(
          process.env.TIFF_MAX_PIXELS,
          100_000_000,
        ),
        maxStreamBytes: positiveInteger(
          process.env.TIFF_MAX_STREAM_BYTES,
          100 * 1024 * 1024,
        ),
        maxWidth: positiveInteger(
          process.env.TIFF_MAX_WIDTH,
          32_768,
        ),
      }),
      new WebpStructureValidator({
        maxAnimationDecodedPixels: positiveInteger(
          process.env.WEBP_MAX_ANIMATION_DECODED_PIXELS,
          500_000_000,
        ),
        maxAnimationDurationMs: positiveInteger(
          process.env.WEBP_MAX_ANIMATION_DURATION_MS,
          5 * 60_000,
        ),
        maxAnimationFrames: positiveInteger(
          process.env.WEBP_MAX_ANIMATION_FRAMES,
          500,
        ),
        maxChunkBytes: positiveInteger(
          process.env.WEBP_MAX_CHUNK_BYTES,
          64 * 1024 * 1024,
        ),
        maxChunks: positiveInteger(
          process.env.WEBP_MAX_CHUNKS,
          10_000,
        ),
        maxHeight: positiveInteger(
          process.env.WEBP_MAX_HEIGHT,
          32_768,
        ),
        maxPixels: positiveInteger(
          process.env.WEBP_MAX_PIXELS,
          100_000_000,
        ),
        maxStreamBytes: positiveInteger(
          process.env.WEBP_MAX_STREAM_BYTES,
          100 * 1024 * 1024,
        ),
        maxWidth: positiveInteger(
          process.env.WEBP_MAX_WIDTH,
          32_768,
        ),
      }),
    ],
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
  );
}

function createVaultPublicationService(
  databasePool: ReturnType<typeof createPostgresPool>,
): VaultPublicationService | undefined {
  const sourceBucket = process.env.VAULT_SOURCE_BUCKET?.trim();
  const publicBucket = process.env.VAULT_PUBLIC_BUCKET?.trim();

  if (!sourceBucket || !publicBucket) {
    return undefined;
  }

  const transformer = createVaultDerivativeTransformer();

  if (!transformer) {
    return undefined;
  }

  return new VaultPublicationService(
    new PostgresVaultFileRepository(databasePool),
    createVaultObjectStore(
      sourceBucket,
      process.env.VAULT_KMS_KEY_ID,
    ),
    createVaultObjectStore(
      publicBucket,
      process.env.VAULT_PUBLIC_KMS_KEY_ID ??
        process.env.VAULT_KMS_KEY_ID,
    ),
    [transformer],
    {
      clock: new SystemClock(),
      ids: new RandomIdGenerator(),
    },
  );
}

function createMonitoringExecutionService(
  databasePool:
    | ReturnType<typeof createPostgresPool>
    | undefined,
): MonitoringExecutionService | undefined {
  if (
    process.env.GOOGLE_VISION_WEB_DETECTION_ENABLED
      ?.trim()
      .toLowerCase() !== "true"
  ) {
    return undefined;
  }

  if (!databasePool) {
    throw new Error(
      "Google Vision 모니터링에는 DATABASE_URL이 필요합니다.",
    );
  }

  const publicBucket = process.env.VAULT_PUBLIC_BUCKET?.trim();

  if (!publicBucket) {
    throw new Error(
      "Google Vision 모니터링에는 VAULT_PUBLIC_BUCKET이 필요합니다.",
    );
  }

  const works = new PostgresWorkRepository(databasePool);
  const detections = new PostgresDetectionRepository(databasePool);
  const files = new PostgresVaultFileRepository(databasePool);
  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };
  const pricing = monitoringProviderPricingFromEnvironment();
  const provider = new MeteredDetectionProvider(
    new GoogleCloudVisionWebProvider({
      ...(process.env.GOOGLE_CLOUD_QUOTA_PROJECT?.trim()
        ? {
            quotaProject:
              process.env.GOOGLE_CLOUD_QUOTA_PROJECT.trim(),
          }
        : {}),
      ...(process.env.GOOGLE_VISION_ENDPOINT?.trim()
        ? { endpoint: process.env.GOOGLE_VISION_ENDPOINT.trim() }
        : {}),
      maxInputBytes: positiveInteger(
        process.env.GOOGLE_VISION_MAX_INPUT_BYTES,
        7 * 1024 * 1024,
      ),
      maxNormalizedResults: positiveInteger(
        process.env.GOOGLE_VISION_MAX_NORMALIZED_RESULTS,
        100,
      ),
      maxResponseBytes: positiveInteger(
        process.env.GOOGLE_VISION_MAX_RESPONSE_BYTES,
        4 * 1024 * 1024,
      ),
      maxResults: positiveInteger(
        process.env.GOOGLE_VISION_MAX_RESULTS,
        50,
      ),
      timeoutMs: positiveInteger(
        process.env.GOOGLE_VISION_TIMEOUT_MS,
        30_000,
      ),
    }),
    new PostgresMonitoringProviderCallRepository(databasePool),
    dependencies,
    {
      ...(pricing ? { pricing } : {}),
      requestedUnits: 1,
      unitType: "image_web_detection",
    },
  );
  const monitoring = new MonitoringService(
    works,
    detections,
    dependencies,
    new MonitoringAuthorizationService(
      new MonitoringAllowlistService(
        new PostgresMonitoringAllowlistRepository(databasePool),
        works,
        dependencies,
      ),
      new LicenseService(
        new PostgresLicenseRepository(databasePool),
        works,
        dependencies,
      ),
    ),
  );

  const target = new WorkMonitoringService(
    works,
    files,
    createVaultObjectStore(
      publicBucket,
      process.env.VAULT_PUBLIC_KMS_KEY_ID ??
        process.env.VAULT_KMS_KEY_ID,
    ),
    provider,
    monitoring,
  );

  return new MonitoringExecutionService(
    target,
    new PostgresMonitoringRunRepository(databasePool),
    dependencies,
    {
      leaseDurationMs: positiveInteger(
        process.env.MONITORING_RUN_LEASE_DURATION_MS,
        5 * 60_000,
      ),
    },
  );
}

function createNotificationEmailDeliveryService(
  databasePool: ReturnType<typeof createPostgresPool>,
): NotificationEmailDeliveryService | undefined {
  const endpoint = process.env.NOTIFICATION_EMAIL_PROVIDER_URL?.trim();
  if (!endpoint) return undefined;
  const url = new URL(endpoint);
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error(
      "운영 환경의 알림 이메일 공급자 URL은 HTTPS여야 합니다.",
    );
  }
  return new NotificationEmailDeliveryService(
    new PostgresNotificationRepository(databasePool),
    new HttpNotificationEmailProvider(endpoint, {
      ...(process.env.NOTIFICATION_EMAIL_PROVIDER_AUTH_TOKEN?.trim()
        ? {
            authToken:
              process.env.NOTIFICATION_EMAIL_PROVIDER_AUTH_TOKEN.trim(),
          }
        : {}),
      timeoutMs: positiveInteger(
        process.env.NOTIFICATION_EMAIL_PROVIDER_TIMEOUT_MS,
        10_000,
      ),
    }),
    { clock: new SystemClock(), ids: new RandomIdGenerator() },
    {
      batchSize: positiveInteger(
        process.env.NOTIFICATION_EMAIL_BATCH_SIZE,
        50,
      ),
      leaseMs: positiveInteger(
        process.env.NOTIFICATION_EMAIL_LEASE_DURATION_MS,
        60_000,
      ),
      maxAttempts: positiveInteger(
        process.env.NOTIFICATION_EMAIL_MAX_ATTEMPTS,
        5,
      ),
      retryBaseDelayMs: positiveInteger(
        process.env.NOTIFICATION_EMAIL_RETRY_BASE_DELAY_MS,
        60_000,
      ),
      workerId: `${workerId}-notification-email`,
    },
  );
}

function createPdfFormatValidator():
  | PdfSandboxServiceValidator
  | PdfSandboxValidator {
  const serviceUrl =
    process.env.PDF_SANDBOX_SERVICE_URL?.trim();

  if (serviceUrl) {
    const authToken =
      process.env.PDF_SANDBOX_AUTH_TOKEN?.trim();

    return new PdfSandboxServiceValidator(serviceUrl, {
      ...(authToken ? { authToken } : {}),
      timeoutMs: positiveInteger(
        process.env.PDF_SANDBOX_SERVICE_TIMEOUT_MS,
        60_000,
      ),
    });
  }

  return new PdfSandboxValidator({
    maxHeapMb: positiveInteger(
      process.env.PDF_MAX_HEAP_MB,
      256,
    ),
    maxImagePixels: positiveInteger(
      process.env.PDF_MAX_IMAGE_PIXELS,
      100_000_000,
    ),
    maxOperators: positiveInteger(
      process.env.PDF_MAX_OPERATORS,
      1_000_000,
    ),
    maxPageDimension: positiveInteger(
      process.env.PDF_MAX_PAGE_DIMENSION,
      20_000,
    ),
    maxPages: positiveInteger(
      process.env.PDF_MAX_PAGES,
      500,
    ),
    maxStreamBytes: positiveInteger(
      process.env.PDF_MAX_STREAM_BYTES,
      100 * 1024 * 1024,
    ),
    timeoutMs: positiveInteger(
      process.env.PDF_SANDBOX_TIMEOUT_MS,
      30_000,
    ),
  });
}

function createVaultObjectStore(
  bucket: string,
  kmsKeyId?: string,
): S3VaultObjectStore {
  const normalizedKmsKeyId = kmsKeyId?.trim();

  return new S3VaultObjectStore(bucket, {
    ...(process.env.AWS_REGION
      ? { region: process.env.AWS_REGION }
      : {}),
    ...(process.env.VAULT_EXPECTED_BUCKET_OWNER
      ? {
          expectedBucketOwner:
            process.env.VAULT_EXPECTED_BUCKET_OWNER,
        }
      : {}),
    ...(process.env.VAULT_S3_ENDPOINT
      ? { endpoint: process.env.VAULT_S3_ENDPOINT }
      : {}),
    ...(process.env.VAULT_S3_FORCE_PATH_STYLE === "true"
      ? { forcePathStyle: true }
      : {}),
    ...(normalizedKmsKeyId
      ? { kmsKeyId: normalizedKmsKeyId }
      : {}),
  });
}

function createCaseEvidenceObjectStore(
  bucket: string,
): S3VaultObjectStore {
  return new S3VaultObjectStore(bucket, {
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
    ...(process.env.CASE_EVIDENCE_KMS_KEY_ID
      ? { kmsKeyId: process.env.CASE_EVIDENCE_KMS_KEY_ID }
      : {}),
  });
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

function scheduleJobPoll(
  consumer: SqsJobConsumer,
  delayMs: number,
): void {
  jobPollingTimer = setTimeout(
    () => void pollJobs(consumer),
    delayMs,
  );
}

function scheduleNotificationEmailPoll(
  service: NotificationEmailDeliveryService,
  delayMs: number,
): void {
  notificationEmailPollingTimer = setTimeout(
    () => void pollNotificationEmails(service),
    delayMs,
  );
}

function scheduleVaultFormatBackfillPoll(
  backfill: VaultFormatValidationBackfill,
  delayMs: number,
): void {
  vaultFormatBackfillPollingTimer = setTimeout(
    () => void pollVaultFormatBackfill(backfill),
    delayMs,
  );
}

function scheduleVaultPublicationBackfillPoll(
  backfill: VaultFormatValidationBackfill,
  delayMs: number,
): void {
  vaultPublicationBackfillPollingTimer = setTimeout(
    () => void pollVaultPublicationBackfill(backfill),
    delayMs,
  );
}

function scheduleEventRetention(service: EventOperationsService, delayMs: number): void {
  eventRetentionTimer = setTimeout(() => void runEventRetention(service), delayMs);
}

async function runEventRetention(service: EventOperationsService): Promise<void> {
  const intervalMs = positiveInteger(process.env.EVENT_RETENTION_INTERVAL_MS, 86_400_000);
  try {
    const result = await service.runRetention();
    process.stdout.write(`${JSON.stringify({ event: "event_retention_completed", ...result })}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ error: error instanceof Error ? error.message : String(error), event: "event_retention_failed" })}\n`);
  } finally {
    if (!shuttingDown) scheduleEventRetention(service, intervalMs);
  }
}

function scheduleCaseCaptureCleanup(
  service: CaseCaptureOperationsService,
  delayMs: number,
): void {
  caseCaptureCleanupTimer = setTimeout(
    () => void runCaseCaptureCleanup(service),
    delayMs,
  );
}

async function runCaseCaptureCleanup(
  service: CaseCaptureOperationsService,
): Promise<void> {
  const intervalMs = positiveInteger(
    process.env.CASE_CAPTURE_ORPHAN_CLEANUP_INTERVAL_MS,
    86_400_000,
  );
  try {
    const result = await service.runOrphanCleanup();
    process.stdout.write(
      `${JSON.stringify({ event: "case_capture_orphan_cleanup_completed", ...result })}\n`,
    );
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        errorType: error instanceof Error ? error.name : "UnknownError",
        event: "case_capture_orphan_cleanup_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) scheduleCaseCaptureCleanup(service, intervalMs);
  }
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

async function pollJobs(
  consumer: SqsJobConsumer,
): Promise<void> {
  try {
    const result = await consumer.poll();

    if (result.received > 0) {
      process.stdout.write(
        `${JSON.stringify({
          event: "job_batch_consumed",
          ...result,
        })}\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "job_poll_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) {
      scheduleJobPoll(consumer, pollIntervalMs);
    }
  }
}

async function pollNotificationEmails(
  service: NotificationEmailDeliveryService,
): Promise<void> {
  try {
    const result = await service.dispatchBatch();
    if (result.claimed > 0) {
      process.stdout.write(
        `${JSON.stringify({
          event: "notification_email_batch_dispatched",
          ...result,
        })}\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "notification_email_poll_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) {
      scheduleNotificationEmailPoll(service, pollIntervalMs);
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

async function pollVaultFormatBackfill(
  backfill: VaultFormatValidationBackfill,
): Promise<void> {
  try {
    const result = await backfill.processBatch();

    if (result.candidates > 0) {
      process.stdout.write(
        `${JSON.stringify({
          event: "vault_format_backfill_batch_processed",
          ...result,
        })}\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "vault_format_backfill_poll_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) {
      scheduleVaultFormatBackfillPoll(
        backfill,
        pollIntervalMs,
      );
    }
  }
}

async function pollVaultPublicationBackfill(
  backfill: VaultFormatValidationBackfill,
): Promise<void> {
  try {
    const result = await backfill.processBatch();

    if (result.candidates > 0) {
      process.stdout.write(
        `${JSON.stringify({
          event: "vault_publication_backfill_batch_processed",
          ...result,
        })}\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        event: "vault_publication_backfill_poll_failed",
      })}\n`,
    );
  } finally {
    if (!shuttingDown) {
      scheduleVaultPublicationBackfillPoll(
        backfill,
        pollIntervalMs,
      );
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

  if (notificationEmailPollingTimer) {
    clearTimeout(notificationEmailPollingTimer);
  }

  if (inboxPollingTimer) {
    clearTimeout(inboxPollingTimer);
  }

  if (jobPollingTimer) {
    clearTimeout(jobPollingTimer);
  }

  if (vaultFormatBackfillPollingTimer) {
    clearTimeout(vaultFormatBackfillPollingTimer);
  }

  if (vaultPublicationBackfillPollingTimer) {
    clearTimeout(vaultPublicationBackfillPollingTimer);
  }

  if (heartbeat) {
    clearInterval(heartbeat);
  }

  if (eventRetentionTimer) {
    clearTimeout(eventRetentionTimer);
  }

  if (caseCaptureCleanupTimer) {
    clearTimeout(caseCaptureCleanupTimer);
  }

  inboxConsumer?.close();
  jobConsumer?.close();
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

function monitoringProviderPricingFromEnvironment():
  | MonitoringProviderPricingSnapshot
  | undefined {
  const pricingVersion =
    process.env.MONITORING_PROVIDER_PRICING_VERSION?.trim();
  const currency =
    process.env.MONITORING_PROVIDER_PRICE_CURRENCY?.trim();
  const unitPrice =
    process.env.MONITORING_PROVIDER_UNIT_PRICE_MICROS?.trim();
  const configured = [pricingVersion, currency, unitPrice].filter(
    Boolean,
  );

  if (configured.length === 0) {
    return undefined;
  }

  if (
    !pricingVersion ||
    !currency ||
    !unitPrice ||
    !/^\d+$/u.test(unitPrice)
  ) {
    throw new Error(
      "공급자 단가는 version, currency, unit price micros를 함께 설정해야 합니다.",
    );
  }

  const unitPriceMicros = Number(unitPrice);

  if (!Number.isSafeInteger(unitPriceMicros)) {
    throw new Error(
      "공급자 마이크로 단가는 안전한 정수 범위여야 합니다.",
    );
  }

  return {
    currency,
    pricingVersion,
    unitPriceMicros,
  };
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
