import { createHash, randomUUID } from "node:crypto";

import {
  CaseService,
  createOutboxEvent,
  IdempotentEventConsumer,
  MonitoringService,
  OutboxDispatcher,
  type OutboxAggregateType,
  Work,
  WorkService,
  WorkspaceService,
  VaultService,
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
  PostgresInboxRepository,
  PostgresOutboxRepository,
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
    const monitoring = new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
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

  it("persists and hashes a quarantined Vault file atomically", async () => {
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
    const body = Buffer.from("postgres-vault-object");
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
    const restored = await vault.listFiles(workspaceId, work.id);
    const event = await pool.query<{
      aggregate_type: string;
      event_type: string;
    }>(
      `
        SELECT aggregate_type, event_type
        FROM outbox_events
        WHERE workspace_id = $1
          AND aggregate_id = $2
      `,
      [workspaceId, upload.file.id],
    );

    expect(completed).toMatchObject({
      actualSizeBytes: body.byteLength,
      status: "quarantined",
    });
    expect(completed.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(restored).toEqual([
      expect.objectContaining({
        id: upload.file.id,
        sha256: completed.sha256,
        versionNumber: 1,
      }),
    ]);
    expect(event.rows).toEqual([
      {
        aggregate_type: "vault_file",
        event_type: "vault.file.quarantined",
      },
    ]);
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
