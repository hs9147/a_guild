import { createHash, randomUUID } from "node:crypto";

import {
  CaseService,
  createOutboxEvent,
  IdempotentEventConsumer,
  MeteredDetectionProvider,
  MonitoringAllowlistReclassificationService,
  MonitoringAllowlistService,
  MonitoringProviderBillingService,
  MonitoringExecutionService,
  MonitoringService,
  type OutboxEvent,
  OutboxDispatcher,
  type OutboxAggregateType,
  Work,
  WorkService,
  WorkspaceService,
  VaultFormatValidationBackfill,
  VaultFormatValidationService,
  VaultMalwareScanService,
  VaultPublicationService,
  VaultService,
  WorkMonitoringService,
} from "@artist-guild/domain";
import type { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import {
  createPostgresPool,
  createPostgresRepositories,
  InMemoryVaultObjectStore,
  PngStructureValidator,
  PostgresInboxRepository,
  PostgresMonitoringRunRepository,
  PostgresMonitoringProviderCallRepository,
  PostgresOutboxRepository,
  PostgresVaultFormatValidationBackfillRepository,
  runPostgresMigrations,
} from "../src/index.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres("PostgreSQL core rights workflow", () => {
  let pool: Pool;

  beforeAll(async () => {
    if (!databaseUrl) {
      return;
    }

    pool = createPostgresPool({
      connectionString: databaseUrl,
      maxConnections: 2,
    });
    await runPostgresMigrations(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("persists works, deduplicated detections, cases and timeline events", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-${randomUUID()}`;
    let sequence = 0;
    const dependencies = {
      clock: {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      ids: {
        next: () => `${workspaceId}-${++sequence}`,
      },
    };
    const works = new WorkService(repositories.works, dependencies);
    const allowlist = new MonitoringAllowlistService(
      repositories.monitoringAllowlist,
      repositories.works,
      dependencies,
    );
    const monitoring = new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
      allowlist,
    );
    const cases = new CaseService(
      repositories.works,
      repositories.detections,
      repositories.cases,
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 검증 작품",
      workspaceId,
    });

    await works.changeStatus(workspaceId, work.id, "active");
    const allowlistEntry = await allowlist.create({
      domain: "example.com",
      workId: work.id,
      workspaceId,
    });
    const duplicateAllowlistEntry = await allowlist.create({
      domain: "EXAMPLE.COM.",
      workId: work.id,
      workspaceId,
    });
    const first = await monitoring.record({
      matchType: "similar",
      provider: "integration-provider",
      sourceUrl: "https://example.com/use?utm_source=integration",
      workId: work.id,
      workspaceId,
    });
    const repeated = await monitoring.record({
      matchType: "exact",
      provider: "integration-provider",
      sourceUrl: "https://example.com/use",
      workId: work.id,
      workspaceId,
    });

    await monitoring.review(
      workspaceId,
      first.id,
      "suspected_infringement",
      "허용 내역 없음",
    );
    const rightsCase = await cases.createFromDetection(
      workspaceId,
      first.id,
      "통합 테스트",
    );
    await cases.changeStatus(
      workspaceId,
      rightsCase.id,
      "reviewing",
      "원본 대조",
    );
    const restoredCases = await cases.list(workspaceId);
    const eventTypes = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1
      `,
      [workspaceId],
    );
    const publishedEvents: string[] = [];
    const dispatcher = new OutboxDispatcher(
      new PostgresOutboxRepository(pool),
      {
        publish: async (event) => {
          if (event.workspaceId === workspaceId) {
            publishedEvents.push(event.id);
          }
        },
      },
      {
        now: () => new Date("2026-07-27T00:00:00.000Z"),
      },
      `integration-worker-${workspaceId}`,
    );
    const dispatchResult = await dispatcher.dispatchBatch();
    const publishedRows = await pool.query<{ count: string }>(
      `
        SELECT count(*)::text AS count
        FROM outbox_events
        WHERE workspace_id = $1 AND published_at IS NOT NULL
      `,
      [workspaceId],
    );

    expect(repeated).toMatchObject({
      id: first.id,
      matchType: "exact",
      occurrenceCount: 2,
    });
    expect(first).toMatchObject({
      reviewNote: "허용 도메인 자동 판정: example.com",
      reviewStatus: "authorized",
    });
    expect(allowlistEntry.created).toBe(true);
    expect(duplicateAllowlistEntry).toMatchObject({
      created: false,
      entry: {
        id: allowlistEntry.entry.id,
      },
    });
    expect(restoredCases).toHaveLength(1);
    expect(restoredCases[0]).toMatchObject({
      status: "reviewing",
      timeline: [
        expect.objectContaining({ type: "created" }),
        expect.objectContaining({
          fromStatus: "new",
          toStatus: "reviewing",
        }),
      ],
    });
    expect(eventTypes.rows.map((row) => row.event_type)).toEqual(
      expect.arrayContaining([
        "work.created",
        "work.activated",
        "detection.created",
        "detection.seen",
        "detection.reviewed",
        "case.created",
        "case.status.changed",
      ]),
    );
    expect(eventTypes.rows).toHaveLength(7);
    expect(dispatchResult).toMatchObject({
      failed: 0,
      published: expect.any(Number),
    });
    expect(
      publishedEvents.some((eventId) =>
        eventId.includes(workspaceId),
      ),
    ).toBe(true);
    expect(publishedRows.rows[0]?.count).toBe("7");
  });

  it("updates allowlist entries and retroactively authorizes only pending detections", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `allowlist-update-${randomUUID()}`;
    const dependencies = {
      clock: {
        now: () => new Date("2026-07-29T10:00:00.000Z"),
      },
      ids: {
        next: () => randomUUID(),
      },
    };
    const works = new WorkService(repositories.works, dependencies);
    const allowlist = new MonitoringAllowlistService(
      repositories.monitoringAllowlist,
      repositories.works,
      dependencies,
    );
    const monitoring = new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
      allowlist,
    );
    const reclassification =
      new MonitoringAllowlistReclassificationService(
        repositories.monitoringAllowlist,
        repositories.detections,
        dependencies,
      );
    const work = await works.create({
      title: "허용 목록 소급 판정 작품",
      workspaceId,
    });

    await works.changeStatus(workspaceId, work.id, "active");
    const pending = await monitoring.record({
      matchType: "exact",
      provider: "integration-provider",
      sourceUrl: "https://cdn.partner.example/pending",
      workId: work.id,
      workspaceId,
    });
    const reviewed = await monitoring.record({
      matchType: "similar",
      provider: "integration-provider",
      sourceUrl: "https://cdn.partner.example/reviewed",
      workId: work.id,
      workspaceId,
    });

    await monitoring.review(
      workspaceId,
      reviewed.id,
      "excluded",
      "사람이 제외함",
    );
    const created = await allowlist.create({
      domain: "placeholder.example",
      note: "교체 전",
      workId: work.id,
      workspaceId,
    });
    const updated = await allowlist.update(
      workspaceId,
      created.entry.id,
      {
        domain: "Partner.Example.",
        includeSubdomains: true,
        note: null,
      },
    );
    const result = await reclassification.reclassify(
      workspaceId,
      updated.id,
    );
    const restoredPending =
      await repositories.detections.findById(
        workspaceId,
        pending.id,
      );
    const restoredReviewed =
      await repositories.detections.findById(
        workspaceId,
        reviewed.id,
      );
    const reviewedEvent = await pool.query<{
      allowlist_entry_id: string;
    }>(
      `
        SELECT payload ->> 'allowlistEntryId' AS allowlist_entry_id
        FROM outbox_events
        WHERE workspace_id = $1
          AND aggregate_id = $2
          AND event_type = 'detection.reviewed'
      `,
      [workspaceId, pending.id],
    );

    expect(updated).toMatchObject({
      domain: "partner.example",
      includeSubdomains: true,
      workId: work.id,
    });
    expect(updated).not.toHaveProperty("note");
    expect(result).toEqual({ authorized: 1, scanned: 1 });
    expect(restoredPending).toMatchObject({
      reviewStatus: "authorized",
    });
    expect(restoredReviewed).toMatchObject({
      reviewNote: "사람이 제외함",
      reviewStatus: "excluded",
    });
    expect(reviewedEvent.rows).toEqual([
      { allowlist_entry_id: updated.id },
    ]);
  });

  it("rolls back the aggregate when its outbox event cannot be stored", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `rollback-${randomUUID()}`;
    const dependencies = {
      clock: {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      ids: {
        next: () => randomUUID(),
      },
    };
    const work = Work.create(
      {
        title: "원자성 검증 작품",
        workspaceId,
      },
      dependencies,
    );
    const snapshot = work.snapshot();
    const invalidEvent = {
      ...createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "work",
          type: "work.created",
          workspaceId,
        },
        dependencies,
      ),
      aggregateType: "invalid" as OutboxAggregateType,
    };

    await expect(
      repositories.works.save(work, [invalidEvent]),
    ).rejects.toThrow();
    await expect(
      repositories.works.findById(workspaceId, snapshot.id),
    ).resolves.toBeNull();
  });

  it("processes the same integration event only once per consumer", async () => {
    const workspaceId = `inbox-${randomUUID()}`;
    const event = createOutboxEvent(
      {
        aggregateId: randomUUID(),
        aggregateType: "work",
        payload: { status: "draft" },
        type: "work.created",
        workspaceId,
      },
      {
        clock: {
          now: () => new Date("2026-07-26T00:00:00.000Z"),
        },
        ids: {
          next: () => randomUUID(),
        },
      },
    );
    let handled = 0;
    const consumer = new IdempotentEventConsumer(
      new PostgresInboxRepository(pool),
      async () => {
        handled += 1;
      },
      {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      "integration-consumer",
      `integration-inbox-${workspaceId}`,
    );

    await expect(consumer.process(event)).resolves.toBe("processed");
    await expect(consumer.process(event)).resolves.toBe("duplicate");

    const receipt = await pool.query<{
      attempts: number;
      status: string;
    }>(
      `
        SELECT status, attempts
        FROM consumer_event_receipts
        WHERE consumer_name = $1 AND event_id = $2
      `,
      ["integration-consumer", event.id],
    );

    expect(handled).toBe(1);
    expect(receipt.rows[0]).toEqual({
      attempts: 1,
      status: "completed",
    });
  });

  it("persists workspaces and memberships", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = randomUUID();
    const editorSubject = `editor-${workspaceId}`;
    const ownerSubject = `owner-${workspaceId}`;
    let nextId = workspaceId;
    const service = new WorkspaceService(repositories.workspaces, {
      clock: {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      ids: {
        next: () => nextId,
      },
    });
    const workspace = await service.create({
      name: "PostgreSQL 권한 팀",
      subject: ownerSubject,
    });
    nextId = randomUUID();
    await service.upsertMembership(
      workspace.id,
      ownerSubject,
      editorSubject,
      "editor",
    );

    await expect(
      service.listForSubject(editorSubject),
    ).resolves.toEqual([
      expect.objectContaining({
        membership: expect.objectContaining({
          role: "editor",
          workspaceId: workspace.id,
        }),
        workspace: expect.objectContaining({
          id: workspace.id,
          name: "PostgreSQL 권한 팀",
        }),
      }),
    ]);
  });

  it("persists Vault quarantine, malware scan and PNG validation atomically", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `vault-${randomUUID()}`;
    let sequence = 0;
    const dependencies = {
      clock: {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      ids: {
        next: () => `${workspaceId}-${++sequence}`,
      },
    };
    await repositories.workspaces.create(
      {
        createdAt: "2026-07-26T00:00:00.000Z",
        createdBySubject: "integration-owner",
        id: workspaceId,
        name: "Vault 통합 작업공간",
        updatedAt: "2026-07-26T00:00:00.000Z",
      },
      {
        createdAt: "2026-07-26T00:00:00.000Z",
        role: "owner",
        subject: "integration-owner",
        updatedAt: "2026-07-26T00:00:00.000Z",
        workspaceId,
      },
    );
    const workService = new WorkService(
      repositories.works,
      dependencies,
    );
    const objectStore = new InMemoryVaultObjectStore();
    const vault = new VaultService(
      repositories.works,
      repositories.vaultFiles,
      objectStore,
      dependencies,
    );
    const work = await workService.create({
      title: "Vault 통합 작품",
      workspaceId,
    });
    const body = createValidPng();
    const upload = await vault.createUpload({
      clientSha256: createHash("sha256").update(body).digest("hex"),
      contentType: "image/png",
      fileKind: "source",
      fileName: "원본.png",
      sizeBytes: body.byteLength,
      workId: work.id,
      workspaceId,
    });
    await vault.putDevelopmentObject(
      workspaceId,
      upload.file.id,
      body,
    );
    const completed = await vault.completeUpload(
      workspaceId,
      upload.file.id,
    );
    const verified = await new VaultMalwareScanService(
      repositories.vaultFiles,
      objectStore,
      {
        scan: async () => ({
          scanner: "clamav",
          verdict: "clean",
        }),
      },
      dependencies,
    ).scan(workspaceId, upload.file.id);
    const validated = await new VaultFormatValidationService(
      repositories.vaultFiles,
      objectStore,
      [new PngStructureValidator()],
      dependencies,
    ).validate(workspaceId, upload.file.id);
    const candidateCount = await pool.query<{ count: string }>(
      `
        SELECT COUNT(*)::text AS count
        FROM outbox_events
        WHERE event_type = 'vault.file.validated'
          AND aggregate_type = 'vault_file'
      `,
    );
    const publicationCandidates =
      await new PostgresVaultFormatValidationBackfillRepository(
        pool,
      ).findReady({
        consumerName: `publication-${workspaceId}`,
        eventType: "vault.file.validated",
        limit: Number(candidateCount.rows[0]?.count ?? "0"),
        maxAttempts: 5,
        now: "2026-07-26T00:01:00.000Z",
        retryDelayMs: 30_000,
      });

    expect(publicationCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          aggregateId: upload.file.id,
          type: "vault.file.validated",
        }),
      ]),
    );
    const publicObjectStore = new InMemoryVaultObjectStore();
    const available = await new VaultPublicationService(
      repositories.vaultFiles,
      objectStore,
      publicObjectStore,
      [
        {
          supports: (contentType) => contentType === "image/png",
          transform: async () => ({
            body: Uint8Array.from([0x52, 0x49, 0x46, 0x46]),
            contentType: "image/webp",
            height: 320,
            processor: "integration-webp-v1",
            width: 640,
          }),
        },
      ],
      dependencies,
    ).publish(workspaceId, upload.file.id);
    await workService.changeStatus(
      workspaceId,
      work.id,
      "active",
    );
    const providerInput: Buffer[] = [];
    const runRepository = new PostgresMonitoringRunRepository(pool);
    const dueBeforeRun = await runRepository.findDue({
      dueBefore: "2026-07-25T00:00:00.000Z",
      limit: 10_000,
      provider: "integration-web-detection",
      reclaimBefore: "2026-07-25T23:55:00.000Z",
      retryBefore: "2026-07-25T23:45:00.000Z",
    });
    const execution = new MonitoringExecutionService(
      new WorkMonitoringService(
        repositories.works,
        repositories.vaultFiles,
        publicObjectStore,
        new MeteredDetectionProvider(
          {
            id: "integration-web-detection",
            search: async (asset) => {
              for await (const chunk of asset.body) {
                providerInput.push(Buffer.from(chunk));
              }

              return [
                {
                  imageUrl:
                    "https://cdn.example.test/copy.webp",
                  matchType: "exact",
                  providerResultId: "provider-result-1",
                  providerScore: 0.99,
                  sourceUrl: "https://example.test/copy",
                },
              ];
            },
            supports: (asset) =>
              asset.contentType === "image/webp" &&
              asset.sizeBytes <= 16,
          },
          new PostgresMonitoringProviderCallRepository(pool),
          dependencies,
          {
            pricing: {
              currency: "KRW",
              pricingVersion: "integration-2026-07",
              unitPriceMicros: 2_500,
            },
            requestedUnits: 1,
            unitType: "image_web_detection",
          },
        ),
        new MonitoringService(
          repositories.works,
          repositories.detections,
          dependencies,
        ),
      ),
      runRepository,
      dependencies,
    );
    const monitoringResult = await execution.execute({
      idempotencyKey: "integration-run-1",
      trigger: "scheduled",
      workId: work.id,
      workspaceId,
    });
    const duplicateMonitoringResult = await execution.execute({
      idempotencyKey: "integration-run-1",
      trigger: "scheduled",
      workId: work.id,
      workspaceId,
    });
    const billingService = new MonitoringProviderBillingService(
      repositories.monitoringProviderCalls,
      repositories.monitoringProviderBilling,
      dependencies,
    );
    const providerCalls = await billingService.list({
      from: "2026-07-26T00:00:00.000Z",
      provider: "integration-web-detection",
      to: "2026-07-26T23:59:59.999Z",
      workId: work.id,
      workspaceId,
    });

    if (!providerCalls[0]) {
      throw new Error("청구 대조 공급자 호출을 찾지 못했습니다.");
    }

    const billingRecord = await billingService.reconcile(
      workspaceId,
      providerCalls[0].id,
      "integration-owner",
      {
        amountMicros: "2200",
        billableUnits: 1,
        currency: "KRW",
        providerReference: "invoice-line-integration-1",
        status: "billed",
      },
    );
    const reconciledProviderCalls = await billingService.list({
      from: "2026-07-26T00:00:00.000Z",
      provider: "integration-web-detection",
      to: "2026-07-26T23:59:59.999Z",
      workId: work.id,
      workspaceId,
    });
    const firstConcurrentClaim = await runRepository.claim({
      id: `${workspaceId}-concurrent-1`,
      idempotencyKey: "concurrent-event-1",
      provider: "integration-concurrency",
      reclaimBefore: "2026-07-26T00:00:00.000Z",
      startedAt: "2026-07-26T00:01:00.000Z",
      trigger: "manual",
      workId: work.id,
      workspaceId,
    });
    const blockedConcurrentClaim = await runRepository.claim({
      id: `${workspaceId}-concurrent-2`,
      idempotencyKey: "concurrent-event-2",
      provider: "integration-concurrency",
      reclaimBefore: "2026-07-26T00:00:00.000Z",
      startedAt: "2026-07-26T00:02:00.000Z",
      trigger: "manual",
      workId: work.id,
      workspaceId,
    });

    if (!firstConcurrentClaim.acquired) {
      throw new Error("첫 동시성 claim이 획득되지 않았습니다.");
    }

    await runRepository.fail(
      workspaceId,
      firstConcurrentClaim.run.id,
      {
        errorCode: "provider_execution_failed",
        finishedAt: "2026-07-26T00:03:00.000Z",
        updatedAt: "2026-07-26T00:03:00.000Z",
      },
    );
    const retriedConcurrentClaim = await runRepository.claim({
      id: `${workspaceId}-concurrent-3`,
      idempotencyKey: "concurrent-event-2",
      provider: "integration-concurrency",
      reclaimBefore: "2026-07-26T00:00:00.000Z",
      startedAt: "2026-07-26T00:04:00.000Z",
      trigger: "manual",
      workId: work.id,
      workspaceId,
    });

    if (!retriedConcurrentClaim.acquired) {
      throw new Error("실패 뒤 동시성 claim이 획득되지 않았습니다.");
    }

    await runRepository.complete(
      workspaceId,
      retriedConcurrentClaim.run.id,
      {
        finishedAt: "2026-07-26T00:05:00.000Z",
        reason: "derivative_unavailable",
        status: "skipped",
        updatedAt: "2026-07-26T00:05:00.000Z",
      },
    );
    const runHistory = await runRepository.findAll({
      from: "2026-07-26T00:00:00.000Z",
      limit: 10,
      provider: "integration-web-detection",
      status: "completed",
      to: "2026-07-26T23:59:59.999Z",
      workId: work.id,
      workspaceId,
    });
    const runSummary = await runRepository.summarize({
      from: "2026-07-26T00:00:00.000Z",
      to: "2026-07-26T23:59:59.999Z",
      workId: work.id,
      workspaceId,
    });
    const dueAfterRun = await runRepository.findDue({
      dueBefore: "2026-07-25T00:00:00.000Z",
      limit: 10_000,
      provider: "integration-web-detection",
      reclaimBefore: "2026-07-25T23:55:00.000Z",
      retryBefore: "2026-07-25T23:45:00.000Z",
    });
    const restored = await vault.listFiles(workspaceId, work.id);
    const stored = await repositories.vaultFiles.findById(
      workspaceId,
      upload.file.id,
    );
    const event = await pool.query<{
      aggregate_type: string;
      event_type: string;
    }>(
      `
        SELECT aggregate_type, event_type
        FROM outbox_events
        WHERE workspace_id = $1
          AND aggregate_id = $2
        ORDER BY event_type ASC
      `,
      [workspaceId, upload.file.id],
    );

    expect(completed).toMatchObject({
      actualSizeBytes: body.byteLength,
      detectedContentType: "image/png",
      status: "quarantined",
    });
    expect(completed.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(verified).toMatchObject({
      malwareScanCompletedAt: "2026-07-26T00:00:00.000Z",
      malwareScanner: "clamav",
      status: "verified",
    });
    expect(validated).toMatchObject({
      formatValidationCompletedAt: "2026-07-26T00:00:00.000Z",
      formatValidator: "png-structure-v1",
      status: "validated",
    });
    expect(available).toMatchObject({
      derivativeContentType: "image/webp",
      derivativeHeight: 320,
      derivativeProcessor: "integration-webp-v1",
      derivativeSizeBytes: 4,
      derivativeWidth: 640,
      sourceStoredAt: "2026-07-26T00:00:00.000Z",
      status: "available",
    });
    expect(dueBeforeRun).toEqual(
      expect.arrayContaining([
        {
          workId: work.id,
          workspaceId,
        },
      ]),
    );
    expect(monitoringResult).toMatchObject({
      executionStatus: "executed",
      monitoring: {
        derivativeFileId: upload.file.id,
        matchesReceived: 1,
        provider: "integration-web-detection",
        recorded: 1,
        status: "completed",
      },
      run: {
        attemptCount: 1,
        idempotencyKey: "integration-run-1",
        status: "completed",
        trigger: "scheduled",
      },
    });
    expect(duplicateMonitoringResult).toMatchObject({
      executionStatus: "duplicate",
      run: {
        id: monitoringResult.run.id,
        status: "completed",
      },
    });
    expect(billingRecord).toMatchObject({
      amountMicros: "2200",
      billableUnits: 1,
      currency: "KRW",
      providerReference: "invoice-line-integration-1",
      status: "billed",
    });
    expect(reconciledProviderCalls).toEqual([
      expect.objectContaining({
        billing: expect.objectContaining({
          id: billingRecord.id,
        }),
        id: providerCalls[0].id,
      }),
    ]);
    expect(blockedConcurrentClaim).toMatchObject({
      acquired: false,
      reason: "in_progress",
      run: {
        id: firstConcurrentClaim.run.id,
        status: "running",
      },
    });
    expect(retriedConcurrentClaim).toMatchObject({
      acquired: true,
      run: {
        id: `${workspaceId}-concurrent-3`,
        status: "running",
      },
    });
    expect(runHistory).toEqual([
      expect.objectContaining({
        id: monitoringResult.run.id,
        matchesReceived: 1,
        provider: "integration-web-detection",
        recorded: 1,
        status: "completed",
      }),
    ]);
    expect(runSummary).toEqual({
      averageDurationMs: 60_000,
      matchesReceived: 1,
      providerCalls: {
        averageDurationMs: 0,
        billing: {
          confirmedCosts: [
            {
              amountMicros: "2200",
              billableUnits: 1,
              currency: "KRW",
            },
          ],
          statusCounts: {
            billed: 1,
            notBilled: 0,
            unreconciled: 0,
          },
        },
        costEstimates: [
          {
            amountMicros: "2500",
            currency: "KRW",
            pricingVersion: "integration-2026-07",
            requestedUnits: 1,
            status: "succeeded",
          },
        ],
        requestedUnits: 1,
        statusCounts: {
          failed: 0,
          started: 0,
          succeeded: 1,
        },
        total: 1,
        unpricedRequestedUnits: 0,
      },
      recorded: 1,
      statusCounts: {
        completed: 1,
        failed: 1,
        running: 0,
        skipped: 1,
      },
      total: 3,
    });
    expect(dueAfterRun).not.toEqual(
      expect.arrayContaining([
        {
          workId: work.id,
          workspaceId,
        },
      ]),
    );
    expect(Buffer.concat(providerInput)).toEqual(
      Buffer.from([0x52, 0x49, 0x46, 0x46]),
    );
    await expect(
      repositories.detections.findAllByWorkspace(
        workspaceId,
        work.id,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        imageUrl: "https://cdn.example.test/copy.webp",
        matchType: "exact",
        provider: "integration-web-detection",
        sourceUrl: "https://example.test/copy",
      }),
    ]);
    expect(restored).toEqual([
      expect.objectContaining({
        derivativeContentType: "image/webp",
        id: upload.file.id,
        detectedContentType: "image/png",
        formatValidator: "png-structure-v1",
        malwareScanner: "clamav",
        sha256: completed.sha256,
        status: "available",
        versionNumber: 1,
      }),
    ]);
    expect(stored).toMatchObject({
      derivativeObjectKey: expect.stringMatching(
        /^public\/.+\/monitoring-v1\.webp$/,
      ),
      objectKey: expect.stringMatching(/^source\//),
      status: "available",
    });
    expect(event.rows).toEqual([
      {
        aggregate_type: "vault_file",
        event_type: "vault.file.available",
      },
      {
        aggregate_type: "vault_file",
        event_type: "vault.file.quarantined",
      },
      {
        aggregate_type: "vault_file",
        event_type: "vault.file.validated",
      },
      {
        aggregate_type: "vault_file",
        event_type: "vault.file.verified",
      },
    ]);
    await expect(
      pool.query(
        "UPDATE vault_files SET sha256 = $1 WHERE id = $2",
        ["f".repeat(64), upload.file.id],
      ),
    ).rejects.toThrow("immutable");
  });

  it("backfills verified Vault events once across concurrent workers", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `vault-backfill-${randomUUID()}`;
    const consumerName = `vault-backfill-consumer-${randomUUID()}`;
    let sequence = 0;
    let currentTime = new Date("2026-07-28T01:00:00.000Z");
    const dependencies = {
      clock: {
        now: () => currentTime,
      },
      ids: {
        next: () => `${workspaceId}-${++sequence}`,
      },
    };
    await pool.query(
      `
        INSERT INTO consumer_event_receipts (
          consumer_name,
          event_id,
          workspace_id,
          event_type,
          status,
          attempts,
          processed_at,
          created_at,
          updated_at
        )
        SELECT
          $1,
          id,
          workspace_id,
          event_type,
          'completed',
          1,
          $2,
          $2,
          $2
        FROM outbox_events
        WHERE event_type = 'vault.file.verified'
        ON CONFLICT (consumer_name, event_id) DO NOTHING
      `,
      [consumerName, currentTime.toISOString()],
    );
    const workService = new WorkService(
      repositories.works,
      dependencies,
    );
    const objectStore = new InMemoryVaultObjectStore();
    const vault = new VaultService(
      repositories.works,
      repositories.vaultFiles,
      objectStore,
      dependencies,
    );
    const work = await workService.create({
      title: "Vault backfill 작품",
      workspaceId,
    });
    const body = createValidPng();
    const upload = await vault.createUpload({
      clientSha256: createHash("sha256").update(body).digest("hex"),
      contentType: "image/png",
      fileKind: "source",
      fileName: "backfill.png",
      sizeBytes: body.byteLength,
      workId: work.id,
      workspaceId,
    });
    await vault.putDevelopmentObject(
      workspaceId,
      upload.file.id,
      body,
    );
    await vault.completeUpload(workspaceId, upload.file.id);
    await new VaultMalwareScanService(
      repositories.vaultFiles,
      objectStore,
      {
        scan: async () => ({
          scanner: "clamav",
          verdict: "clean",
        }),
      },
      dependencies,
    ).scan(workspaceId, upload.file.id);

    const source =
      new PostgresVaultFormatValidationBackfillRepository(pool);
    const ready = await source.findReady({
      consumerName,
      eventType: "vault.file.verified",
      limit: 10,
      maxAttempts: 5,
      now: currentTime.toISOString(),
      retryDelayMs: 30_000,
    });
    const verifiedEvent = ready.find(
      (event) => event.aggregateId === upload.file.id,
    );

    expect(verifiedEvent).toBeDefined();

    const validation = new VaultFormatValidationService(
      repositories.vaultFiles,
      objectStore,
      [new PngStructureValidator()],
      dependencies,
    );
    const failedProcessor = new IdempotentEventConsumer(
      new PostgresInboxRepository(pool),
      async () => {
        throw new Error("temporary object-store error");
      },
      dependencies.clock,
      consumerName,
      "vault-backfill-worker-failed",
    );

    await expect(
      failedProcessor.process(verifiedEvent!),
    ).rejects.toThrow("temporary object-store error");
    await expect(
      source.findReady({
        consumerName,
        eventType: "vault.file.verified",
        limit: 10,
        maxAttempts: 5,
        now: currentTime.toISOString(),
        retryDelayMs: 30_000,
      }),
    ).resolves.not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: verifiedEvent!.id }),
      ]),
    );

    currentTime = new Date("2026-07-28T01:00:30.000Z");
    await pool.query(
      `
        UPDATE consumer_event_receipts
        SET attempts = 5
        WHERE consumer_name = $1 AND event_id = $2
      `,
      [consumerName, verifiedEvent!.id],
    );
    await expect(
      source.findReady({
        consumerName,
        eventType: "vault.file.verified",
        limit: 10,
        maxAttempts: 5,
        now: currentTime.toISOString(),
        retryDelayMs: 30_000,
      }),
    ).resolves.not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: verifiedEvent!.id }),
      ]),
    );
    await pool.query(
      `
        UPDATE consumer_event_receipts
        SET attempts = 1
        WHERE consumer_name = $1 AND event_id = $2
      `,
      [consumerName, verifiedEvent!.id],
    );
    await expect(
      source.findReady({
        consumerName,
        eventType: "vault.file.verified",
        limit: 10,
        maxAttempts: 5,
        now: currentTime.toISOString(),
        retryDelayMs: 30_000,
      }),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: verifiedEvent!.id }),
      ]),
    );

    let enterHandler!: () => void;
    let releaseHandler!: () => void;
    const handlerEntered = new Promise<void>((resolve) => {
      enterHandler = resolve;
    });
    const handlerReleased = new Promise<void>((resolve) => {
      releaseHandler = resolve;
    });
    const handler = async (event: OutboxEvent): Promise<void> => {
      enterHandler();
      await handlerReleased;
      await validation.validate(
        event.workspaceId,
        event.aggregateId,
      );
    };
    const firstProcessor = new IdempotentEventConsumer(
      new PostgresInboxRepository(pool),
      handler,
      dependencies.clock,
      consumerName,
      "vault-backfill-worker-a",
    );
    const secondProcessor = new IdempotentEventConsumer(
      new PostgresInboxRepository(pool),
      handler,
      dependencies.clock,
      consumerName,
      "vault-backfill-worker-b",
    );
    const backfill = new VaultFormatValidationBackfill(
      source,
      firstProcessor,
      dependencies.clock,
      consumerName,
      { batchSize: 10 },
    );

    const firstBatch = backfill.processBatch();
    await handlerEntered;
    await expect(
      secondProcessor.process(verifiedEvent!),
    ).resolves.toBe("busy");
    releaseHandler();
    await expect(firstBatch).resolves.toMatchObject({
      candidates: expect.any(Number),
      failed: 0,
      processed: expect.any(Number),
    });

    const remaining = await source.findReady({
      consumerName,
      eventType: "vault.file.verified",
      limit: 100,
      maxAttempts: 5,
      now: currentTime.toISOString(),
      retryDelayMs: 30_000,
    });
    const receipt = await pool.query<{
      attempts: number;
      status: string;
    }>(
      `
        SELECT attempts, status
        FROM consumer_event_receipts
        WHERE consumer_name = $1 AND event_id = $2
      `,
      [consumerName, verifiedEvent!.id],
    );

    await expect(
      repositories.vaultFiles.findById(
        workspaceId,
        upload.file.id,
      ),
    ).resolves.toMatchObject({
      formatValidator: "png-structure-v1",
      status: "validated",
    });
    expect(
      remaining.some(
        (event) => event.aggregateId === upload.file.id,
      ),
    ).toBe(false);
    expect(receipt.rows[0]).toEqual({
      attempts: 2,
      status: "completed",
    });
  });

  it("enforces workspace row-level security in PostgreSQL", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceA = `rls-a-${randomUUID()}`;
    const workspaceB = `rls-b-${randomUUID()}`;
    let sequence = 0;
    const works = new WorkService(repositories.works, {
      clock: {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      ids: {
        next: () => `rls-work-${++sequence}-${randomUUID()}`,
      },
    });
    const workA = await works.create({
      title: "작업공간 A 작품",
      workspaceId: workspaceA,
    });
    const workB = await works.create({
      title: "작업공간 B 작품",
      workspaceId: workspaceB,
    });
    const vault = new VaultService(
      repositories.works,
      repositories.vaultFiles,
      new InMemoryVaultObjectStore(),
      {
        clock: {
          now: () => new Date("2026-07-26T00:00:00.000Z"),
        },
        ids: {
          next: () => `rls-file-${++sequence}-${randomUUID()}`,
        },
      },
    );
    const vaultFileA = await vault.createUpload({
      clientSha256: "a".repeat(64),
      contentType: "image/png",
      fileKind: "source",
      fileName: "a.png",
      sizeBytes: 1,
      workId: workA.id,
      workspaceId: workspaceA,
    });
    const vaultFileB = await vault.createUpload({
      clientSha256: "b".repeat(64),
      contentType: "image/png",
      fileKind: "source",
      fileName: "b.png",
      sizeBytes: 1,
      workId: workB.id,
      workspaceId: workspaceB,
    });
    const monitoringRuns = new PostgresMonitoringRunRepository(pool);
    const runA = await monitoringRuns.claim({
      id: `rls-run-a-${randomUUID()}`,
      idempotencyKey: "rls-a",
      provider: "rls-provider",
      reclaimBefore: "2026-07-25T23:55:00.000Z",
      startedAt: "2026-07-26T00:00:00.000Z",
      trigger: "manual",
      workId: workA.id,
      workspaceId: workspaceA,
    });
    const runB = await monitoringRuns.claim({
      id: `rls-run-b-${randomUUID()}`,
      idempotencyKey: "rls-b",
      provider: "rls-provider",
      reclaimBefore: "2026-07-25T23:55:00.000Z",
      startedAt: "2026-07-26T00:00:00.000Z",
      trigger: "manual",
      workId: workB.id,
      workspaceId: workspaceB,
    });

    if (!runA.acquired || !runB.acquired) {
      throw new Error("RLS 모니터링 실행 fixture를 만들지 못했습니다.");
    }

    const monitoringProviderCalls =
      new PostgresMonitoringProviderCallRepository(pool);
    const providerCallA = {
      id: `rls-provider-call-a-${randomUUID()}`,
      monitoringRunId: runA.run.id,
      provider: "rls-provider",
      requestedUnits: 1,
      startedAt: "2026-07-26T00:00:00.000Z",
      status: "started" as const,
      unitType: "image_web_detection",
      updatedAt: "2026-07-26T00:00:00.000Z",
      workId: workA.id,
      workspaceId: workspaceA,
    };
    const providerCallB = {
      id: `rls-provider-call-b-${randomUUID()}`,
      monitoringRunId: runB.run.id,
      provider: "rls-provider",
      requestedUnits: 1,
      startedAt: "2026-07-26T00:00:00.000Z",
      status: "started" as const,
      unitType: "image_web_detection",
      updatedAt: "2026-07-26T00:00:00.000Z",
      workId: workB.id,
      workspaceId: workspaceB,
    };
    await monitoringProviderCalls.start(providerCallA);
    await monitoringProviderCalls.start(providerCallB);
    const billingA =
      await repositories.monitoringProviderBilling.save({
        billableUnits: 0,
        createdAt: "2026-07-26T00:01:00.000Z",
        createdBySubject: "owner-a",
        id: `rls-billing-a-${randomUUID()}`,
        monitoringProviderCallId: providerCallA.id,
        reconciledAt: "2026-07-26T00:01:00.000Z",
        status: "not_billed",
        workspaceId: workspaceA,
      });
    const billingB =
      await repositories.monitoringProviderBilling.save({
        billableUnits: 0,
        createdAt: "2026-07-26T00:01:00.000Z",
        createdBySubject: "owner-b",
        id: `rls-billing-b-${randomUUID()}`,
        monitoringProviderCallId: providerCallB.id,
        reconciledAt: "2026-07-26T00:01:00.000Z",
        status: "not_billed",
        workspaceId: workspaceB,
      });

    const allowlistA =
      await repositories.monitoringAllowlist.save({
        createdAt: "2026-07-26T00:00:00.000Z",
        domain: "allowed-a.example",
        id: `rls-allowlist-a-${randomUUID()}`,
        includeSubdomains: false,
        updatedAt: "2026-07-26T00:00:00.000Z",
        workId: workA.id,
        workspaceId: workspaceA,
      });
    const allowlistB =
      await repositories.monitoringAllowlist.save({
        createdAt: "2026-07-26T00:00:00.000Z",
        domain: "allowed-b.example",
        id: `rls-allowlist-b-${randomUUID()}`,
        includeSubdomains: false,
        updatedAt: "2026-07-26T00:00:00.000Z",
        workId: workB.id,
        workspaceId: workspaceB,
      });

    const role = await pool.query<{ rolsuper: boolean }>(
      `
        SELECT rolsuper
        FROM pg_roles
        WHERE rolname = current_user
      `,
    );
    const isSuperuser = role.rows[0]?.rolsuper === true;

    if (isSuperuser) {
      await pool.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_rls_test'
          ) THEN
            CREATE ROLE artist_guild_rls_test NOLOGIN;
          END IF;
        END
        $$
      `);
      await pool.query(
        "GRANT USAGE ON SCHEMA public TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON works TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON vault_files TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON monitoring_runs TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON monitoring_provider_calls TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON monitoring_provider_billing_records TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON monitoring_allowlist_entries TO artist_guild_rls_test",
      );
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      if (isSuperuser) {
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
      }

      await client.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceA],
      );
      const visibleFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM works
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[workA.id, workB.id]],
      );
      const crossTenantUpdate = await client.query(
        "UPDATE works SET title = $1 WHERE id = $2",
        ["변경되면 안 됨", workB.id],
      );
      const visibleVaultFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM vault_files
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[vaultFileA.file.id, vaultFileB.file.id]],
      );
      const crossTenantVaultUpdate = await client.query(
        "UPDATE vault_files SET file_name = $1 WHERE id = $2",
        ["변경되면 안 됨.png", vaultFileB.file.id],
      );
      const visibleRunsFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM monitoring_runs
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[runA.run.id, runB.run.id]],
      );
      const crossTenantRunUpdate = await client.query(
        "UPDATE monitoring_runs SET updated_at = $1 WHERE id = $2",
        ["2026-07-26T00:01:00.000Z", runB.run.id],
      );
      const visibleProviderCallsFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM monitoring_provider_calls
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[providerCallA.id, providerCallB.id]],
      );
      const crossTenantProviderCallUpdate = await client.query(
        `
          UPDATE monitoring_provider_calls
          SET updated_at = $1
          WHERE id = $2
        `,
        ["2026-07-26T00:01:00.000Z", providerCallB.id],
      );
      const visibleBillingFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM monitoring_provider_billing_records
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[billingA.record.id, billingB.record.id]],
      );
      const crossTenantBillingUpdate = await client.query(
        `
          UPDATE monitoring_provider_billing_records
          SET note = $1
          WHERE id = $2
        `,
        ["변경되면 안 됨", billingB.record.id],
      );
      const visibleAllowlistFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM monitoring_allowlist_entries
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[allowlistA.entry.id, allowlistB.entry.id]],
      );
      const crossTenantAllowlistUpdate = await client.query(
        `
          UPDATE monitoring_allowlist_entries
          SET note = $1
          WHERE id = $2
        `,
        ["변경되면 안 됨", allowlistB.entry.id],
      );

      await client.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceB],
      );
      const visibleFromB = await client.query<{
        id: string;
        title: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id, title
          FROM works
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[workA.id, workB.id]],
      );

      expect(visibleFromA.rows).toEqual([
        { id: workA.id, workspace_id: workspaceA },
      ]);
      expect(crossTenantUpdate.rowCount).toBe(0);
      expect(visibleVaultFromA.rows).toEqual([
        { id: vaultFileA.file.id, workspace_id: workspaceA },
      ]);
      expect(crossTenantVaultUpdate.rowCount).toBe(0);
      expect(visibleRunsFromA.rows).toEqual([
        { id: runA.run.id, workspace_id: workspaceA },
      ]);
      expect(crossTenantRunUpdate.rowCount).toBe(0);
      expect(visibleProviderCallsFromA.rows).toEqual([
        {
          id: providerCallA.id,
          workspace_id: workspaceA,
        },
      ]);
      expect(crossTenantProviderCallUpdate.rowCount).toBe(0);
      expect(visibleBillingFromA.rows).toEqual([
        {
          id: billingA.record.id,
          workspace_id: workspaceA,
        },
      ]);
      expect(crossTenantBillingUpdate.rowCount).toBe(0);
      expect(visibleAllowlistFromA.rows).toEqual([
        {
          id: allowlistA.entry.id,
          workspace_id: workspaceA,
        },
      ]);
      expect(crossTenantAllowlistUpdate.rowCount).toBe(0);
      expect(visibleFromB.rows).toEqual([
        {
          id: workB.id,
          title: "작업공간 B 작품",
          workspace_id: workspaceB,
        },
      ]);

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
});

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function createValidPng(): Uint8Array {
  const header = new Uint8Array(13);
  writeUint32(header, 0, 1);
  writeUint32(header, 4, 1);
  header[8] = 8;
  header[9] = 6;

  return concatBytes(
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    pngChunk("IDAT", Uint8Array.from([0x78, 0x9c])),
    pngChunk("IEND"),
  );
}

function pngChunk(
  type: string,
  data: Uint8Array = new Uint8Array(),
): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const result = new Uint8Array(12 + data.byteLength);
  writeUint32(result, 0, data.byteLength);
  result.set(typeBytes, 4);
  result.set(data, 8);
  writeUint32(
    result,
    8 + data.byteLength,
    crc32(concatBytes(typeBytes, data)),
  );
  return result;
}

function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.byteLength, 0),
  );
  let offset = 0;

  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }

  return result;
}

function writeUint32(
  target: Uint8Array,
  offset: number,
  value: number,
): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffff_ffff;

  for (const byte of bytes) {
    crc ^= byte;

    for (let bit = 0; bit < 8; bit += 1) {
      crc =
        (crc & 1) !== 0
          ? (0xedb8_8320 ^ (crc >>> 1)) >>> 0
          : crc >>> 1;
    }
  }

  return (crc ^ 0xffff_ffff) >>> 0;
}
