import { createHash, randomUUID } from "node:crypto";

import {
  CaseCaptureService,
  CaseEvidenceAttachmentService,
  CaseEvidenceFormatValidationService,
  CaseEvidenceMalwareScanService,
  CaseResponseService,
  CaseResponseDeliveryService,
  CaseService,
  canonicalLicenseAcceptanceValue,
  createOutboxEvent,
  EvidencePackageService,
  IdempotentEventConsumer,
  LicenseAcceptanceService,
  LicenseService,
  LicenseSignatureEnvelopeService,
  LicenseTemplateService,
  LicenseDocumentService,
  LicenseExpirationNotificationSchedulerService,
  LicenseDetectionReclassificationService,
  type LicenseDocumentRenderInput,
  MeteredDetectionProvider,
  MonitoringAuthorizationService,
  MonitoringAllowlistReclassificationService,
  MonitoringAllowlistService,
  MonitoringProviderBillingService,
  MonitoringProviderBillingImportService,
  MonitoringProviderBillingFetchConfigurationService,
  MonitoringExecutionService,
  MonitoringService,
  NotificationEmailDeliveryService,
  NotificationService,
  type OutboxEvent,
  OutboxDispatcher,
  type OutboxAggregateType,
  Work,
  WorkService,
  WorkspaceService,
  WorkspaceDeletionService,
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
  HmacEvidenceManifestIntegrity,
  InMemoryVaultObjectStore,
  monitoringProviderBillingSourceObjectKey,
  NodeLicenseAcceptanceSecurity,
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

  it("persists immutable work provenance revisions and creator identity", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-work-provenance-${randomUUID()}`;
    let now = new Date("2026-08-02T00:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => randomUUID() },
    };
    const works = new WorkService(repositories.works, dependencies);
    const created = await works.create(
      {
        authoredAt: "2026-07-01T00:00:00.000Z",
        description: "초기 provenance",
        firstPublishedAt: "2026-07-10T00:00:00.000Z",
        publicationUrls: ["https://portfolio.example/work#hero"],
        title: "PostgreSQL provenance 작품",
        workspaceId,
      },
      "provenance-artist",
    );
    now = new Date("2026-08-02T00:01:00.000Z");
    const revised = await works.reviseMetadata(
      workspaceId,
      created.id,
      "provenance-editor",
      {
        publicationUrls: [
          "https://portfolio.example/work",
          "https://social.example/posts/1",
        ],
        title: "PostgreSQL provenance 공개 작품",
      },
    );
    const restored = await works.get(workspaceId, created.id);
    const revisions = await pool.query<{
      changed_by_subject: string;
      revision_number: number;
      title: string;
    }>(
      `
        SELECT revision_number, title, changed_by_subject
        FROM work_metadata_revisions
        WHERE workspace_id = $1 AND work_id = $2
        ORDER BY revision_number ASC
      `,
      [workspaceId, created.id],
    );
    const events = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, created.id],
    );

    expect(restored).toEqual(revised);
    expect(revised).toMatchObject({
      authoredAt: "2026-07-01T00:00:00.000Z",
      createdBySubject: "provenance-artist",
      currentRevisionNumber: 2,
      firstPublishedAt: "2026-07-10T00:00:00.000Z",
      publicationUrls: [
        "https://portfolio.example/work",
        "https://social.example/posts/1",
      ],
    });
    expect(revisions.rows).toEqual([
      {
        changed_by_subject: "provenance-artist",
        revision_number: 1,
        title: "PostgreSQL provenance 작품",
      },
      {
        changed_by_subject: "provenance-editor",
        revision_number: 2,
        title: "PostgreSQL provenance 공개 작품",
      },
    ]);
    expect(events.rows.map((row) => row.event_type)).toEqual([
      "work.created",
      "work.metadata.revised",
    ]);
    await expect(
      pool.query(
        "UPDATE works SET title = 'tampered' WHERE id = $1",
        [created.id],
      ),
    ).rejects.toThrow("requires the next revision");
    await expect(
      pool.query(
        `
          UPDATE works
          SET title = 'tampered',
              current_revision_number = current_revision_number + 1
          WHERE id = $1
        `,
        [created.id],
      ),
    ).rejects.toThrow("revision snapshot is missing");
    await expect(
      pool.query(
        "UPDATE work_metadata_revisions SET title = title WHERE work_id = $1",
        [created.id],
      ),
    ).rejects.toThrow("revision is immutable");
    expect(await repositories.works.findById("another-workspace", created.id)).toBeNull();

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (role.rows[0]?.rolsuper === true) {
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
        "GRANT SELECT ON work_metadata_revisions TO artist_guild_rls_test",
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hidden = await client.query(
          "SELECT work_id FROM work_metadata_revisions WHERE work_id = $1",
          [created.id],
        );
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspaceId],
        );
        const visible = await client.query<{ work_id: string }>(
          "SELECT work_id FROM work_metadata_revisions WHERE work_id = $1 ORDER BY revision_number",
          [created.id],
        );
        expect(hidden.rows).toEqual([]);
        expect(visible.rows).toHaveLength(2);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  });

  it("persists license lifecycle and uses accepted domains for monitoring authorization", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-license-${randomUUID()}`;
    let sequence = 0;
    let now = new Date("2026-08-01T00:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: {
        next: () => `${workspaceId}-${++sequence}`,
      },
    };
    const works = new WorkService(repositories.works, dependencies);
    const templates = new LicenseTemplateService(
      repositories.licenseTemplates,
      dependencies,
    );
    const licenses = new LicenseService(
      repositories.licenses,
      repositories.works,
      dependencies,
      repositories.licenseTemplates,
    );
    const allowlist = new MonitoringAllowlistService(
      repositories.monitoringAllowlist,
      repositories.works,
      dependencies,
    );
    const monitoring = new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
      new MonitoringAuthorizationService(allowlist, licenses),
    );
    const work = await works.create({
      title: "PostgreSQL 라이선스 작품",
      workspaceId,
    });

    await works.changeStatus(workspaceId, work.id, "active");
    const template = await templates.create({
      createdBySubject: "artist-1",
      defaultValidityDays: 45,
      domains: [
        {
          domain: "licensed.example",
          includeSubdomains: true,
        },
      ],
      terms: {
        allowAiTraining: false,
        allowMerchandise: false,
        allowModification: false,
        allowRedistribution: false,
        allowSublicensing: false,
        amountMicros: "99000000",
        creditRequired: true,
        currency: "KRW",
        exclusive: false,
        media: ["웹"],
        paymentStatus: "paid",
        territories: ["KR"],
        usageType: "commercial",
      },
      name: "PostgreSQL 웹 상업 템플릿",
      workspaceId,
    });
    const revisedTemplate = await templates.revise(
      workspaceId,
      template.id,
      { description: "PostgreSQL 템플릿 리비전" },
      "template-editor",
    );
    const created = await licenses.create({
      buyerEmail: "buyer@example.com",
      buyerName: "PostgreSQL 구매자",
      createdBySubject: "artist-1",
      templateId: template.id,
      validFrom: "2026-07-01T00:00:00.000Z",
      workId: work.id,
      workspaceId,
    });
    await licenses.changeStatus(
      workspaceId,
      created.id,
      { status: "issued" },
      "artist-1",
    );
    const accepted = await licenses.changeStatus(
      workspaceId,
      created.id,
      { status: "accepted" },
      "buyer-1",
    );
    const pendingHistorical = await new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
    ).record({
      detectedAt: "2026-07-15T00:00:00.000Z",
      matchType: "exact",
      provider: "postgres-license-retro-provider",
      sourceUrl: "https://retro.licensed.example/historical",
      workId: work.id,
      workspaceId,
    });
    const reclassified = await new LicenseDetectionReclassificationService(
      repositories.licenses,
      repositories.detections,
      dependencies,
    ).reclassify(workspaceId, created.id);
    const renewal = await licenses.renew({
      buyerEmail: null,
      createdBySubject: "artist-2",
      licenseId: created.id,
      workspaceId,
    });
    const renewalChain = await licenses.listRenewalChain(
      workspaceId,
      renewal.id,
    );
    const authorized = await monitoring.record({
      matchType: "exact",
      provider: "postgres-license-provider",
      sourceUrl: "https://cdn.licensed.example/accepted",
      workId: work.id,
      workspaceId,
    });

    expect(accepted).toMatchObject({
      acceptedBySubject: "buyer-1",
      effectivityStatus: "active",
      status: "accepted",
      templateId: template.id,
      templateRevisionNumber: 2,
      terms: {
        amountMicros: "99000000",
        currency: "KRW",
      },
    });
    expect(reclassified).toEqual({ authorized: 1, scanned: 1 });
    await expect(
      repositories.detections.findById(workspaceId, pendingHistorical.id),
    ).resolves.toMatchObject({
      reviewNote: `라이선스 소급 판정: ${created.id} (licensed.example)`,
      reviewStatus: "authorized",
    });
    expect(renewal).toMatchObject({
      renewedFromLicenseId: created.id,
      renewalRootLicenseId: created.id,
      revisionNumber: 2,
      status: "draft",
      templateId: template.id,
      templateRevisionNumber: 2,
      validFrom: created.validUntil,
    });
    expect(renewal).not.toHaveProperty("buyerEmail");
    expect(renewalChain.map((item) => item.id)).toEqual([
      created.id,
      renewal.id,
    ]);
    expect(authorized).toMatchObject({
      reviewNote: `유효한 라이선스 자동 판정: ${created.id} (licensed.example)`,
      reviewStatus: "authorized",
    });
    expect(revisedTemplate.revisions).toHaveLength(2);
    const templateEvents = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM outbox_events
       WHERE workspace_id = $1 AND aggregate_id = $2
       ORDER BY occurred_at, id`,
      [workspaceId, template.id],
    );
    expect(templateEvents.rows.map((row) => row.event_type)).toEqual([
      "license.template.created",
      "license.template.revised",
    ]);
    const renewalEvents = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM outbox_events
       WHERE workspace_id = $1 AND aggregate_id = $2
       ORDER BY occurred_at, id`,
      [workspaceId, renewal.id],
    );
    expect(renewalEvents.rows.map((row) => row.event_type)).toEqual([
      "license.renewal.created",
    ]);
    await expect(
      pool.query(
        "UPDATE license_template_revisions SET name = name WHERE template_id = $1",
        [template.id],
      ),
    ).rejects.toThrow("license template revision is immutable");
    await expect(
      pool.query(
        `UPDATE license_templates
         SET name = 'tampered', current_revision_number = current_revision_number + 1
         WHERE id = $1`,
        [template.id],
      ),
    ).rejects.toThrow("revision snapshot is missing");
    await expect(
      pool.query(
        "UPDATE licenses SET template_revision_number = 1 WHERE id = $1",
        [created.id],
      ),
    ).rejects.toThrow("license template origin is immutable");
    await expect(
      pool.query(
        "UPDATE licenses SET revision_number = 3 WHERE id = $1",
        [renewal.id],
      ),
    ).rejects.toThrow("license renewal identity is immutable");
    await expect(
      pool.query(
        `INSERT INTO licenses (
           id, workspace_id, work_id, buyer_name, buyer_email,
           external_reference, status, terms, template_id,
           template_revision_number, valid_from, valid_until,
           revision_number, renewed_from_license_id,
           renewal_root_license_id, created_by_subject, issued_at,
           issued_by_subject, accepted_at, accepted_by_subject,
           revoked_at, revoked_by_subject, revocation_reason,
           created_at, updated_at
         )
         SELECT $3, workspace_id, work_id, buyer_name, buyer_email,
           external_reference, 'draft', terms, template_id,
           template_revision_number, valid_until, valid_until + interval '1 day',
           4, id, renewal_root_license_id, created_by_subject, NULL,
           NULL, NULL, NULL, NULL, NULL, NULL, created_at, updated_at
         FROM licenses
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, created.id, `${workspaceId}-tampered-renewal`],
      ),
    ).rejects.toThrow("license renewal predecessor is invalid");
    expect(
      await repositories.licenseTemplates.findById(
        "another-workspace",
        template.id,
      ),
    ).toBeNull();
    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (role.rows[0]?.rolsuper === true) {
      await pool.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_rls_test'
          ) THEN
            CREATE ROLE artist_guild_rls_test NOLOGIN;
          END IF;
        END $$
      `);
      await pool.query(
        "GRANT USAGE ON SCHEMA public TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT ON license_templates, license_template_revisions TO artist_guild_rls_test",
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hidden = await client.query(
          "SELECT id FROM license_templates WHERE id = $1",
          [template.id],
        );
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspaceId],
        );
        const visible = await client.query(
          "SELECT revision_number FROM license_template_revisions WHERE template_id = $1",
          [template.id],
        );
        expect(hidden.rows).toEqual([]);
        expect(visible.rows).toHaveLength(2);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    await expect(
      licenses.get("another-workspace", created.id),
    ).rejects.toBeInstanceOf(Error);

    now = new Date("2026-08-02T00:00:00.000Z");
    await licenses.changeStatus(
      workspaceId,
      created.id,
      { note: "계약 종료", status: "revoked" },
      "artist-1",
    );
    const pending = await monitoring.record({
      matchType: "similar",
      provider: "postgres-license-provider",
      sourceUrl: "https://cdn.licensed.example/revoked",
      workId: work.id,
      workspaceId,
    });

    expect(pending.reviewStatus).toBe("pending");
  });

  it("atomically persists buyer license acceptance evidence and isolates sessions", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `acceptance-${randomUUID()}`;
    let sequence = 0;
    const dependencies = {
      clock: { now: () => new Date("2026-08-08T00:00:00.000Z") },
      ids: { next: () => `${workspaceId}-${++sequence}` },
    };
    const works = new WorkService(repositories.works, dependencies);
    const licenses = new LicenseService(
      repositories.licenses,
      repositories.works,
      dependencies,
    );
    const security = new NodeLicenseAcceptanceSecurity();
    const acceptances = new LicenseAcceptanceService(
      repositories.licenseAcceptanceSessions,
      repositories.licenses,
      repositories.works,
      security,
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 구매자 수락 작품",
      workspaceId,
    });
    const license = await licenses.create({
      buyerEmail: "buyer@example.com",
      buyerName: "PostgreSQL 구매자",
      createdBySubject: "artist-acceptance",
      terms: {
        allowAiTraining: false,
        allowMerchandise: false,
        allowModification: false,
        allowRedistribution: false,
        allowSublicensing: false,
        amountMicros: "1000000",
        creditRequired: true,
        currency: "KRW",
        exclusive: false,
        media: ["웹"],
        paymentStatus: "paid",
        territories: ["KR"],
        usageType: "commercial",
      },
      validFrom: "2026-08-01T00:00:00.000Z",
      validUntil: "2027-08-01T00:00:00.000Z",
      workId: work.id,
      workspaceId,
    });
    await licenses.changeStatus(
      workspaceId,
      license.id,
      { status: "issued" },
      "artist-acceptance",
    );
    const session = await acceptances.create(
      workspaceId,
      license.id,
      "artist-acceptance",
      3_600,
    );
    const command = {
      accessToken: session.accessToken,
      clientIp: "127.0.0.1",
      consent: true as const,
      sessionId: session.id,
      signerEmail: "buyer@example.com",
      signerName: "PostgreSQL 구매자",
      userAgent: "postgres-vitest",
      workspaceId,
    };
    const [first, second] = await Promise.all([
      acceptances.acceptPublic(command),
      acceptances.acceptPublic(command),
    ]);
    const acceptedLicense = await licenses.get(workspaceId, license.id);
    const stored = await pool.query<{
      acceptance_evidence_sha256: string;
      license_snapshot: { status: string };
      status: string;
      token_hash: string;
    }>(
      `SELECT acceptance_evidence_sha256, license_snapshot, status, token_hash
       FROM license_acceptance_sessions
       WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, session.id],
    );
    const eventTypes = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM outbox_events
       WHERE workspace_id = $1 AND aggregate_id = $2
       ORDER BY occurred_at, id`,
      [workspaceId, license.id],
    );

    expect(first.session.status).toBe("accepted");
    expect(second.session).toEqual(first.session);
    expect(acceptedLicense).toMatchObject({
      acceptedBySubject: `license-acceptance-session:${session.id}`,
      status: "accepted",
    });
    expect(stored.rows[0]).toMatchObject({
      license_snapshot: { status: "issued" },
      status: "accepted",
      token_hash: security.sha256(session.accessToken),
    });
    expect(stored.rows[0]?.token_hash).not.toBe(session.accessToken);
    expect(stored.rows[0]?.license_snapshot).not.toHaveProperty(
      "createdBySubject",
    );
    expect(stored.rows[0]?.license_snapshot).not.toHaveProperty(
      "issuedBySubject",
    );
    expect(stored.rows[0]?.acceptance_evidence_sha256).toMatch(
      /^[a-f0-9]{64}$/u,
    );
    expect(eventTypes.rows.map((row) => row.event_type)).toEqual([
      "license.created",
      "license.status.changed",
      "license.acceptance.session.created",
      "license.status.changed",
      "license.acceptance.completed",
    ]);
    const acceptanceEventPayloads = await pool.query<{ payload: unknown }>(
      `SELECT payload FROM outbox_events
       WHERE workspace_id = $1 AND aggregate_id = $2
         AND event_type LIKE 'license.acceptance.%'`,
      [workspaceId, license.id],
    );
    expect(JSON.stringify(acceptanceEventPayloads.rows)).not.toContain(
      session.accessToken,
    );
    await expect(
      pool.query(
        `UPDATE license_acceptance_sessions
         SET accepted_by_name = 'tampered'
         WHERE workspace_id = $1 AND id = $2`,
        [workspaceId, session.id],
      ),
    ).rejects.toThrow("terminal license acceptance session is immutable");
    expect(
      await repositories.licenseAcceptanceSessions.findById(
        "another-workspace",
        session.id,
      ),
    ).toBeNull();

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (role.rows[0]?.rolsuper === true) {
      await pool.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_rls_test'
          ) THEN
            CREATE ROLE artist_guild_rls_test NOLOGIN;
          END IF;
        END $$
      `);
      await pool.query(
        "GRANT USAGE ON SCHEMA public TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT ON license_acceptance_sessions TO artist_guild_rls_test",
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hidden = await client.query(
          "SELECT id FROM license_acceptance_sessions WHERE id = $1",
          [session.id],
        );
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspaceId],
        );
        const visible = await client.query(
          "SELECT id FROM license_acceptance_sessions WHERE id = $1",
          [session.id],
        );
        expect(hidden.rows).toEqual([]);
        expect(visible.rows).toEqual([{ id: session.id }]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  });

  it("persists, deduplicates, delivers, and isolates license expiry notifications", async () => {
    const repositories = createPostgresRepositories(pool);
    let now = new Date("2026-08-01T00:00:00.000Z");
    let sequence = 0;
    const prefix = `notification-${randomUUID()}`;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `${prefix}-${++sequence}` },
    };
    const workspace = await new WorkspaceService(
      repositories.workspaces,
      dependencies,
    ).create({
      name: "만료 알림 작업공간",
      subject: "notification-artist",
    });
    const works = new WorkService(repositories.works, dependencies);
    const work = await works.create(
      {
        title: "만료 예정 PostgreSQL 작품",
        workspaceId: workspace.id,
      },
      "notification-artist",
    );
    const licenses = new LicenseService(
      repositories.licenses,
      repositories.works,
      dependencies,
    );
    const license = await licenses.create({
      buyerName: "만료 예정 구매자",
      createdBySubject: "notification-artist",
      terms: {
        allowAiTraining: false,
        allowMerchandise: false,
        allowModification: false,
        allowRedistribution: false,
        allowSublicensing: false,
        amountMicros: "1000000",
        creditRequired: true,
        currency: "KRW",
        exclusive: false,
        media: ["웹"],
        paymentStatus: "paid",
        territories: ["KR"],
        usageType: "commercial",
      },
      validFrom: "2026-07-01T00:00:00.000Z",
      validUntil: "2026-08-10T00:00:00.000Z",
      workId: work.id,
      workspaceId: workspace.id,
    });
    await licenses.changeStatus(
      workspace.id,
      license.id,
      { status: "issued" },
      "notification-artist",
    );
    await licenses.changeStatus(
      workspace.id,
      license.id,
      { status: "accepted" },
      "notification-buyer",
    );
    const notifications = new NotificationService(
      repositories.notifications,
      dependencies,
      repositories.licenses,
    );
    await notifications.updatePreference(
      workspace.id,
      "notification-artist",
      {
        email: "notification-artist@example.com",
        licenseExpiryEmail: true,
        licenseExpiryLeadDays: 14,
      },
    );
    const scheduler = new LicenseExpirationNotificationSchedulerService(
      repositories.notifications,
      dependencies,
      { batchSize: 100 },
    );

    const firstTick = await scheduler.tick();
    const secondTick = await scheduler.tick();
    const [created] = await notifications.list(
      workspace.id,
      "notification-artist",
    );
    expect(firstTick.created).toBeGreaterThanOrEqual(1);
    expect(secondTick.created).toBe(0);
    expect(created).toMatchObject({
      licenseId: license.id,
      recipientSubject: "notification-artist",
      type: "license_expiring",
      validUntil: "2026-08-10T00:00:00.000Z",
    });
    await expect(
      notifications.list(workspace.id, "another-artist"),
    ).resolves.toEqual([]);

    now = new Date("2026-08-01T00:01:00.000Z");
    const delivery = new NotificationEmailDeliveryService(
      repositories.notifications,
      {
        providerId: "postgres-test-provider",
        send: async () => ({
          providerMessageId: "postgres-provider-message",
          sentAt: now.toISOString(),
        }),
      },
      dependencies,
      { workerId: "postgres-notification-worker" },
    );
    await expect(delivery.dispatchBatch()).resolves.toMatchObject({
      failed: 0,
      sent: 1,
    });
    const delivered = (
      await notifications.list(workspace.id, "notification-artist")
    )[0]!;
    expect(delivered.deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          attempts: 1,
          channel: "email",
          provider: "postgres-test-provider",
          status: "sent",
        }),
      ]),
    );

    now = new Date("2026-08-01T00:02:00.000Z");
    let concurrentSequence = 0;
    const concurrentNotifications = new NotificationService(
      repositories.notifications,
      {
        clock: { now: () => new Date("2026-08-01T00:03:00.000Z") },
        ids: { next: () => `${prefix}-concurrent-${++concurrentSequence}` },
      },
      repositories.licenses,
    );
    const [read, concurrentRead] = await Promise.all([
      notifications.markRead(
        workspace.id,
        delivered.id,
        "notification-artist",
      ),
      concurrentNotifications.markRead(
        workspace.id,
        delivered.id,
        "notification-artist",
      ),
    ]);
    expect([
      now.toISOString(),
      "2026-08-01T00:03:00.000Z",
    ]).toContain(read.readAt);
    expect(concurrentRead.readAt).toBe(read.readAt);
    const renewal = await licenses.renew({
      createdBySubject: "notification-artist",
      licenseId: license.id,
      workspaceId: workspace.id,
    });
    await licenses.changeStatus(
      workspace.id,
      renewal.id,
      { status: "issued" },
      "notification-artist",
    );
    await licenses.changeStatus(
      workspace.id,
      renewal.id,
      { status: "accepted" },
      "notification-buyer",
    );
    const [resolved] = await notifications.list(
      workspace.id,
      "notification-artist",
    );
    expect(resolved).toMatchObject({
      id: delivered.id,
      resolution: {
        at: now.toISOString(),
        licenseId: renewal.id,
        type: "license_renewed",
      },
    });
    const eventTypes = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM outbox_events
       WHERE workspace_id = $1 AND aggregate_id = $2
       ORDER BY occurred_at, id`,
      [workspace.id, delivered.id],
    );
    expect(eventTypes.rows.map((row) => row.event_type)).toEqual([
      "notification.created",
      "notification.delivery.sent",
      "notification.read",
    ]);
    await expect(
      pool.query(
        "UPDATE notifications SET title = 'tampered' WHERE id = $1",
        [delivered.id],
      ),
    ).rejects.toThrow("notification content is immutable");
    expect(
      await repositories.notifications.findByIdForRecipient(
        "another-workspace",
        delivered.id,
        "notification-artist",
      ),
    ).toBeNull();
    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (role.rows[0]?.rolsuper === true) {
      await pool.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_roles WHERE rolname = 'artist_guild_rls_test'
          ) THEN
            CREATE ROLE artist_guild_rls_test NOLOGIN;
          END IF;
        END $$
      `);
      await pool.query(
        `GRANT SELECT ON notification_preferences, notifications,
           notification_deliveries TO artist_guild_rls_test`,
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hidden = await client.query(
          "SELECT id FROM notifications WHERE id = $1",
          [delivered.id],
        );
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspace.id],
        );
        const visible = await client.query(
          "SELECT id FROM notifications WHERE id = $1",
          [delivered.id],
        );
        expect(hidden.rows).toEqual([]);
        expect(visible.rows).toEqual([{ id: delivered.id }]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  });

  it("persists signed evidence manifests, download audits, immutability, and RLS", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-evidence-${randomUUID()}`;
    let sequence = 0;
    const dependencies = {
      clock: {
        now: () => new Date("2026-08-01T00:00:00.000Z"),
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
    const service = new EvidencePackageService(
      repositories.cases,
      repositories.caseCaptures,
      repositories.caseEvidenceAttachments,
      repositories.caseResponses,
      repositories.caseResponseDeliveries,
      repositories.detections,
      repositories.works,
      repositories.vaultFiles,
      repositories.licenses,
      repositories.evidencePackages,
      new HmacEvidenceManifestIntegrity(
        "0123456789abcdef0123456789abcdef",
        { keyId: "postgres-test-key-v1" },
      ),
      {
        render: async () =>
          new TextEncoder().encode("%PDF-1.4\n%%EOF\n"),
      },
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 증거 작품",
      workspaceId,
    });

    await works.changeStatus(workspaceId, work.id, "active");
    const detection = await monitoring.record({
      matchType: "exact",
      provider: "postgres-evidence-provider",
      sourceUrl: "https://evidence.example/copied",
      workId: work.id,
      workspaceId,
    });
    await monitoring.review(
      workspaceId,
      detection.id,
      "suspected_infringement",
      "라이선스 없음",
    );
    const rightsCase = await cases.createFromDetection(
      workspaceId,
      detection.id,
      "증거 생성",
    );
    const created = await service.createForCase(
      workspaceId,
      rightsCase.id,
      "artist-evidence",
    );
    const restored = await service.get(workspaceId, created.id);
    const listed = await service.list(workspaceId, rightsCase.id);
    const json = await service.exportJson(
      workspaceId,
      created.id,
      "artist-evidence",
    );
    const events = await pool.query<{
      event_type: string;
      payload: Record<string, unknown>;
    }>(
      `
        SELECT event_type, payload
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, created.id],
    );

    expect(restored).toEqual(created);
    expect(listed).toEqual([
      expect.objectContaining({
        id: created.id,
        integrity: created.integrity,
      }),
    ]);
    expect(JSON.parse(json)).toMatchObject({ id: created.id });
    expect(events.rows).toEqual([
      expect.objectContaining({
        event_type: "evidence.package.created",
      }),
      expect.objectContaining({
        event_type: "evidence.package.downloaded",
        payload: expect.objectContaining({
          downloadedBySubject: "artist-evidence",
          format: "json",
        }),
      }),
    ]);
    await expect(
      pool.query(
        "UPDATE evidence_packages SET manifest = manifest WHERE id = $1",
        [created.id],
      ),
    ).rejects.toThrow("evidence package record is immutable");

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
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
        "GRANT SELECT ON evidence_packages TO artist_guild_rls_test",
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
        ["another-workspace"],
      );
      const hidden = await client.query(
        "SELECT id FROM evidence_packages WHERE id = $1",
        [created.id],
      );
      await client.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceId],
      );
      const visible = await client.query<{ id: string }>(
        "SELECT id FROM evidence_packages WHERE id = $1",
        [created.id],
      );

      expect(hidden.rows).toEqual([]);
      expect(visible.rows).toEqual([{ id: created.id }]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  it("persists versioned case captures, terminal immutability, events, and RLS", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-capture-${randomUUID()}`;
    let now = new Date("2026-08-01T00:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => randomUUID() },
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
    const captureService = new CaseCaptureService(
      repositories.cases,
      repositories.caseCaptures,
      dependencies,
      {
        objectStore: {
          store: async (input) =>
            `case-captures/${input.captureId}/${input.sha256}.snapshot`,
        },
        provider: {
          capture: async (sourceUrl) => ({
            bytes: new TextEncoder().encode("captured response"),
            contentType: "text/html",
            finalUrl: sourceUrl,
            httpStatus: 200,
          }),
        },
        browserScreenshotProvider: {
          capture: async (sourceUrl) => ({
            browserRenderer: "playwright-chromium-test-v1",
            bytes: Uint8Array.from([
              0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a,
              0x0a, 1,
            ]),
            contentType: "image/png",
            finalUrl: sourceUrl,
            httpStatus: 200,
            screenshotHeight: 900,
            screenshotWidth: 1440,
          }),
        },
      },
    );
    const work = await works.create({
      title: "PostgreSQL 캡처 작품",
      workspaceId,
    });
    await works.changeStatus(workspaceId, work.id, "active");
    const detection = await monitoring.record({
      matchType: "exact",
      provider: "postgres-capture-provider",
      sourceUrl: "https://public.example.org/copied",
      workId: work.id,
      workspaceId,
    });
    await monitoring.review(
      workspaceId,
      detection.id,
      "suspected_infringement",
    );
    const rightsCase = await cases.createFromDetection(
      workspaceId,
      detection.id,
    );
    const first = await captureService.request(
      workspaceId,
      rightsCase.id,
      "capture-artist",
    );
    const second = await captureService.request(
      workspaceId,
      rightsCase.id,
      "capture-artist",
    );
    const browserRequest = await captureService.request(
      workspaceId,
      rightsCase.id,
      "capture-artist",
      undefined,
      "browser_screenshot",
    );
    now = new Date("2026-08-01T00:01:00.000Z");
    const captured = await captureService.execute(workspaceId, first.id);
    const browserCaptured = await captureService.execute(
      workspaceId,
      browserRequest.id,
    );
    const listed = await captureService.list(workspaceId, rightsCase.id);
    const events = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, first.id],
    );

    expect(second.versionNumber).toBe(2);
    expect(browserRequest.versionNumber).toBe(3);
    expect(captured).toMatchObject({
      status: "captured",
      versionNumber: 1,
    });
    expect(captured).not.toHaveProperty("objectKey");
    expect(browserCaptured).toMatchObject({
      browserRenderer: "playwright-chromium-test-v1",
      captureType: "browser_screenshot",
      contentType: "image/png",
      screenshotHeight: 900,
      screenshotWidth: 1440,
      status: "captured",
    });
    expect(listed).toHaveLength(3);
    expect(events.rows.map((row) => row.event_type)).toEqual([
      "case.capture.requested",
      "case.capture.completed",
    ]);
    await expect(
      pool.query(
        "UPDATE case_captures SET updated_at = updated_at WHERE id = $1",
        [captured.id],
      ),
    ).rejects.toThrow("case capture terminal record is immutable");
    await expect(
      pool.query(
        "UPDATE case_captures SET capture_type = 'browser_screenshot' WHERE id = $1",
        [second.id],
      ),
    ).rejects.toThrow("case capture request metadata is immutable");

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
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
        "GRANT SELECT ON case_captures TO artist_guild_rls_test",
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
        ["another-workspace"],
      );
      const hidden = await client.query(
        "SELECT id FROM case_captures WHERE id = $1",
        [captured.id],
      );
      await client.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceId],
      );
      const visible = await client.query<{ id: string }>(
        "SELECT id FROM case_captures WHERE id = $1",
        [captured.id],
      );
      expect(hidden.rows).toEqual([]);
      expect(visible.rows).toEqual([{ id: captured.id }]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  it("persists verified user evidence, immutable transitions, manifest inclusion, events, and RLS", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-attachment-${randomUUID()}`;
    let now = new Date("2026-08-01T00:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => randomUUID() },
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
    const objects = new InMemoryVaultObjectStore({
      uploadUrlPrefix: "/v1/case-evidence/uploads",
    });
    const uploads = new CaseEvidenceAttachmentService(
      repositories.cases,
      repositories.caseEvidenceAttachments,
      objects,
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 사용자 증거 작품",
      workspaceId,
    });
    await works.changeStatus(workspaceId, work.id, "active");
    const detection = await monitoring.record({
      matchType: "exact",
      provider: "postgres-attachment-provider",
      sourceUrl: "https://public.example.org/submitted",
      workId: work.id,
      workspaceId,
    });
    await monitoring.review(
      workspaceId,
      detection.id,
      "suspected_infringement",
    );
    const rightsCase = await cases.createFromDetection(
      workspaceId,
      detection.id,
    );
    const body = createValidPng();
    const sha256 = createHash("sha256").update(body).digest("hex");
    const created = await uploads.createUpload(
      workspaceId,
      rightsCase.id,
      "attachment-artist",
      {
        clientSha256: sha256,
        contentType: "image/png",
        fileName: "postgres-submitted.png",
        note: "PostgreSQL 증거 첨부",
        sizeBytes: body.byteLength,
      },
    );
    await uploads.putDevelopmentObject(
      workspaceId,
      created.attachment.id,
      body,
    );
    now = new Date("2026-08-01T00:01:00.000Z");
    await uploads.completeUpload(workspaceId, created.attachment.id);
    now = new Date("2026-08-01T00:02:00.000Z");
    await new CaseEvidenceMalwareScanService(
      repositories.caseEvidenceAttachments,
      objects,
      {
        scan: async () => ({
          scanner: "clamav-test-v1",
          verdict: "clean",
        }),
      },
      dependencies,
    ).scan(workspaceId, created.attachment.id);
    now = new Date("2026-08-01T00:03:00.000Z");
    const available = await new CaseEvidenceFormatValidationService(
      repositories.caseEvidenceAttachments,
      objects,
      [new PngStructureValidator()],
      dependencies,
    ).validate(workspaceId, created.attachment.id);
    const second = await uploads.createUpload(
      workspaceId,
      rightsCase.id,
      "attachment-artist",
      {
        clientSha256: sha256,
        contentType: "image/png",
        fileName: "postgres-submitted-v2.png",
        sizeBytes: body.byteLength,
      },
    );
    const evidence = await new EvidencePackageService(
      repositories.cases,
      repositories.caseCaptures,
      repositories.caseEvidenceAttachments,
      repositories.caseResponses,
      repositories.caseResponseDeliveries,
      repositories.detections,
      repositories.works,
      repositories.vaultFiles,
      repositories.licenses,
      repositories.evidencePackages,
      new HmacEvidenceManifestIntegrity("p".repeat(32)),
      { render: async () => new Uint8Array() },
      dependencies,
    ).createForCase(workspaceId, rightsCase.id, "attachment-artist");
    const events = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, created.attachment.id],
    );

    expect(available).toMatchObject({
      formatValidator: "png-structure-v1",
      sha256,
      status: "available",
      versionNumber: 1,
    });
    expect(available).not.toHaveProperty("evidenceObjectKey");
    expect(second.attachment.versionNumber).toBe(2);
    expect(evidence.manifest.attachments).toEqual([
      expect.objectContaining({
        id: created.attachment.id,
        origin: "user_submitted",
        status: "available",
      }),
    ]);
    expect(JSON.stringify(evidence.manifest.attachments)).not.toContain(
      "ObjectKey",
    );
    expect(events.rows.map((row) => row.event_type)).toEqual([
      "case.evidence.attachment.created",
      "case.evidence.attachment.quarantined",
      "case.evidence.attachment.verified",
      "case.evidence.attachment.available",
    ]);
    await expect(
      pool.query(
        "UPDATE case_evidence_attachments SET updated_at = updated_at WHERE id = $1",
        [created.attachment.id],
      ),
    ).rejects.toThrow("transition is invalid or terminal");

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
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
        "GRANT SELECT ON case_evidence_attachments TO artist_guild_rls_test",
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
        ["another-workspace"],
      );
      const hidden = await client.query(
        "SELECT id FROM case_evidence_attachments WHERE id = $1",
        [created.attachment.id],
      );
      await client.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceId],
      );
      const visible = await client.query<{ id: string }>(
        "SELECT id FROM case_evidence_attachments WHERE id = $1",
        [created.attachment.id],
      );
      expect(hidden.rows).toEqual([]);
      expect(visible.rows).toEqual([{ id: created.attachment.id }]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  it("persists response revisions, exact approval, immutable history, events, and RLS", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-response-${randomUUID()}`;
    let now = new Date("2026-08-01T01:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => randomUUID() },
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
    const service = new CaseResponseService(
      repositories.cases,
      repositories.caseResponses,
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 대응 문서 작품",
      workspaceId,
    });
    await works.changeStatus(workspaceId, work.id, "active");
    const detection = await monitoring.record({
      matchType: "exact",
      provider: "postgres-response-provider",
      sourceUrl: "https://public.example.org/response",
      workId: work.id,
      workspaceId,
    });
    await monitoring.review(
      workspaceId,
      detection.id,
      "suspected_infringement",
    );
    const rightsCase = await cases.createFromDetection(
      workspaceId,
      detection.id,
    );
    const created = await service.create(
      workspaceId,
      rightsCase.id,
      "response-artist",
      {
        body: "작품 사용 중단을 요청합니다.",
        channel: "email",
        recipientAddress: "rights@example.org",
        responseType: "takedown_request",
        subject: "작품 사용 중단 요청",
      },
    );
    now = new Date("2026-08-01T01:01:00.000Z");
    await service.revise(workspaceId, created.id, "response-editor", {
      body: "작품 사용 중단과 삭제 확인을 요청합니다.",
      channel: "email",
      recipientAddress: "rights@example.org",
      recipientName: "Rights Team",
      subject: "작품 사용 중단 및 삭제 요청",
    });
    now = new Date("2026-08-01T01:02:00.000Z");
    const approved = await service.approve(
      workspaceId,
      created.id,
      "response-owner",
    );
    const restored = await service.get(workspaceId, created.id);
    const events = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, created.id],
    );

    expect(restored).toEqual(approved);
    expect(approved).toMatchObject({
      approvedBySubject: "response-owner",
      approvedRevisionNumber: 2,
      currentRevisionNumber: 2,
      status: "approved",
    });
    expect(approved.revisions).toHaveLength(2);
    expect(events.rows.map((row) => row.event_type)).toEqual([
      "case.response.created",
      "case.response.revised",
      "case.response.approved",
    ]);
    await expect(
      pool.query(
        `
          UPDATE case_response_revisions
          SET subject = subject
          WHERE workspace_id = $1 AND response_id = $2 AND revision_number = 1
        `,
        [workspaceId, created.id],
      ),
    ).rejects.toThrow("revision is immutable");
    await expect(
      pool.query(
        "UPDATE case_responses SET updated_at = updated_at WHERE id = $1",
        [created.id],
      ),
    ).rejects.toThrow("transition is invalid");

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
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
        "GRANT SELECT ON case_responses, case_response_revisions TO artist_guild_rls_test",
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
        ["another-workspace"],
      );
      const hidden = await client.query(
        "SELECT id FROM case_responses WHERE id = $1",
        [created.id],
      );
      const hiddenRevisions = await client.query(
        "SELECT response_id FROM case_response_revisions WHERE response_id = $1",
        [created.id],
      );
      await client.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceId],
      );
      const visible = await client.query<{ id: string }>(
        "SELECT id FROM case_responses WHERE id = $1",
        [created.id],
      );
      expect(hidden.rows).toEqual([]);
      expect(hiddenRevisions.rows).toEqual([]);
      expect(visible.rows).toEqual([{ id: created.id }]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  it("persists approved response delivery outcomes and immutable inbound ledgers", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-response-delivery-${randomUUID()}`;
    let now = new Date("2026-08-01T02:00:00.000Z");
    let providerCalls = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => randomUUID() },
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
    const responses = new CaseResponseService(
      repositories.cases,
      repositories.caseResponses,
      dependencies,
    );
    const deliveries = new CaseResponseDeliveryService(
      repositories.cases,
      repositories.caseResponses,
      repositories.caseResponseDeliveries,
      {
        providerId: "postgres-mail",
        send: async () => {
          providerCalls += 1;
          return {
            providerMessageId: `message-${randomUUID()}`,
            submittedAt: now.toISOString(),
          };
        },
      },
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 대응 발송 작품",
      workspaceId,
    });
    await works.changeStatus(workspaceId, work.id, "active");
    const detection = await monitoring.record({
      matchType: "exact",
      provider: "postgres-delivery-provider",
      sourceUrl: "https://public.example.org/delivery",
      workId: work.id,
      workspaceId,
    });
    await monitoring.review(
      workspaceId,
      detection.id,
      "suspected_infringement",
    );
    const rightsCase = await cases.createFromDetection(
      workspaceId,
      detection.id,
    );
    await cases.changeStatus(workspaceId, rightsCase.id, "reviewing");
    await cases.changeStatus(
      workspaceId,
      rightsCase.id,
      "contact_prepared",
    );
    const response = await responses.create(
      workspaceId,
      rightsCase.id,
      "response-artist",
      {
        body: "승인된 발송 원문입니다.",
        channel: "email",
        recipientAddress: "rights@example.org",
        responseType: "takedown_request",
        subject: "작품 사용 중단 요청",
      },
    );
    now = new Date("2026-08-01T02:01:00.000Z");
    const approved = await responses.approve(
      workspaceId,
      response.id,
      "response-owner",
    );
    now = new Date("2026-08-01T02:02:00.000Z");
    const concurrent = await Promise.all([
      deliveries.send(
        workspaceId,
        response.id,
        "postgres-send-once",
      ),
      deliveries.send(
        workspaceId,
        response.id,
        "postgres-send-once",
      ),
    ]);
    const submitted = await deliveries.get(workspaceId, concurrent[0]!.id);
    const delivered = await deliveries.recordStatus(
      workspaceId,
      submitted.id,
      {
        occurredAt: "2026-08-01T02:03:00.000Z",
        providerEventId: "provider-event-once",
        status: "delivered",
      },
    );
    await deliveries.recordStatus(workspaceId, submitted.id, {
      occurredAt: "2026-08-01T02:04:00.000Z",
      providerEventId: "provider-event-once",
      status: "delivered",
    });
    const inbound = await deliveries.recordInbound(
      workspaceId,
      submitted.id,
      "response-artist",
      {
        body: "게시물을 삭제했습니다.",
        channel: "email",
        idempotencyKey: "postgres-inbound-once",
        receivedAt: "2026-08-01T02:05:00.000Z",
        senderAddress: "rights@example.org",
        subject: "Re: 작품 사용 중단 요청",
      },
    );
    const duplicateInbound = await deliveries.recordInbound(
      workspaceId,
      submitted.id,
      "response-artist",
      {
        body: "중복 본문",
        channel: "email",
        idempotencyKey: "postgres-inbound-once",
        senderAddress: "duplicate@example.org",
      },
    );
    const providerEvents = await pool.query<{ count: string }>(
      `
        SELECT count(*)::text AS count
        FROM case_response_delivery_provider_events
        WHERE workspace_id = $1 AND delivery_id = $2
      `,
      [workspaceId, submitted.id],
    );
    const eventTypes = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, submitted.id],
    );

    expect(new Set(concurrent.map((item) => item.id)).size).toBe(1);
    expect(providerCalls).toBe(1);
    expect(delivered).toMatchObject({
      approvedRevision: approved.revisions[0],
      approvedRevisionNumber: 1,
      deliveredAt: "2026-08-01T02:03:00.000Z",
      status: "delivered",
    });
    expect(duplicateInbound).toEqual(inbound);
    expect(await deliveries.listInbound(workspaceId, submitted.id)).toEqual([
      inbound,
    ]);
    expect(providerEvents.rows[0]?.count).toBe("1");
    expect(eventTypes.rows.map((row) => row.event_type)).toEqual(
      expect.arrayContaining([
        "case.response.delivery.requested",
        "case.response.delivery.submitted",
        "case.response.delivery.delivered",
        "case.response.inbound.recorded",
      ]),
    );
    expect(eventTypes.rows).toHaveLength(4);
    await expect(
      pool.query(
        "UPDATE case_response_deliveries SET updated_at = updated_at WHERE id = $1",
        [submitted.id],
      ),
    ).rejects.toThrow("transition is invalid or terminal");
    await expect(
      pool.query(
        "UPDATE case_response_inbound_responses SET body = body WHERE id = $1",
        [inbound.id],
      ),
    ).rejects.toThrow("ledger record is immutable");
    expect(
      await repositories.caseResponseDeliveries.findById(
        "another-workspace",
        submitted.id,
      ),
    ).toBeNull();

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (role.rows[0]?.rolsuper === true) {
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
        "GRANT SELECT ON case_response_deliveries, case_response_delivery_provider_events, case_response_inbound_responses TO artist_guild_rls_test",
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hidden = await client.query(
          "SELECT id FROM case_response_deliveries WHERE id = $1",
          [submitted.id],
        );
        const hiddenInbound = await client.query(
          "SELECT id FROM case_response_inbound_responses WHERE id = $1",
          [inbound.id],
        );
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspaceId],
        );
        const visible = await client.query<{ id: string }>(
          "SELECT id FROM case_response_deliveries WHERE id = $1",
          [submitted.id],
        );
        expect(hidden.rows).toEqual([]);
        expect(hiddenInbound.rows).toEqual([]);
        expect(visible.rows).toEqual([{ id: submitted.id }]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  });

  it("persists immutable license document snapshots, events, idempotency, and RLS", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-license-document-${randomUUID()}`;
    let sequence = 0;
    const dependencies = {
      clock: { now: () => new Date("2026-08-01T02:00:00.000Z") },
      ids: { next: () => `${workspaceId}-${++sequence}` },
    };
    const works = new WorkService(repositories.works, dependencies);
    const licenses = new LicenseService(
      repositories.licenses,
      repositories.works,
      dependencies,
    );
    const renderer = {
      rendererVersion: "postgres-license-pdf-test-v1",
      render: async (input: LicenseDocumentRenderInput) =>
        new TextEncoder().encode(
          [
            input.id,
            input.licenseId,
            input.licenseRevisionNumber,
            input.licenseSnapshot.status,
            input.workId,
            input.workSnapshot.title,
            input.createdAt,
          ].join("|"),
        ),
    };
    const documents = new LicenseDocumentService(
      repositories.licenses,
      repositories.works,
      repositories.licenseDocuments,
      renderer,
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 라이선스 문서 작품",
      workspaceId,
    });
    const license = await licenses.create({
      buyerName: "PostgreSQL 문서 구매자",
      createdBySubject: "artist-1",
      terms: {
        allowAiTraining: false,
        allowMerchandise: true,
        allowModification: false,
        allowRedistribution: false,
        allowSublicensing: false,
        amountMicros: "120000000",
        creditRequired: true,
        currency: "KRW",
        exclusive: false,
        media: ["웹"],
        paymentStatus: "paid",
        territories: ["KR"],
        usageType: "commercial",
      },
      validFrom: "2026-07-01T00:00:00.000Z",
      validUntil: "2026-09-01T00:00:00.000Z",
      workId: work.id,
      workspaceId,
    });
    await licenses.changeStatus(
      workspaceId,
      license.id,
      { status: "issued" },
      "artist-1",
    );
    const created = await documents.create(
      workspaceId,
      license.id,
      "artist-1",
    );
    const duplicate = await documents.create(
      workspaceId,
      license.id,
      "artist-2",
    );
    const restored = await documents.get(workspaceId, created.id);
    await documents.renderPdf(workspaceId, created.id, "auditor-1");
    const eventTypes = await pool.query<{ event_type: string }>(
      `
        SELECT event_type
        FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspaceId, created.id],
    );

    expect(duplicate).toEqual(created);
    expect(restored).toEqual(created);
    expect(eventTypes.rows.map((row) => row.event_type)).toEqual([
      "license.document.created",
      "license.document.downloaded",
    ]);
    await expect(
      pool.query(
        "UPDATE license_documents SET created_at = created_at WHERE id = $1",
        [created.id],
      ),
    ).rejects.toThrow("license document is immutable");
    expect(
      await repositories.licenseDocuments.findById(
        "another-workspace",
        created.id,
      ),
    ).toBeNull();

    const role = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (role.rows[0]?.rolsuper === true) {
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
        "GRANT SELECT ON license_documents TO artist_guild_rls_test",
      );
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE artist_guild_rls_test");
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hidden = await client.query(
          "SELECT id FROM license_documents WHERE id = $1",
          [created.id],
        );
        await client.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspaceId],
        );
        const visible = await client.query<{ id: string }>(
          "SELECT id FROM license_documents WHERE id = $1",
          [created.id],
        );
        expect(hidden.rows).toEqual([]);
        expect(visible.rows).toEqual([{ id: created.id }]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  });

  it("atomically persists external signature completion and license acceptance", async () => {
    const repositories = createPostgresRepositories(pool);
    const workspaceId = `test-license-signature-${randomUUID()}`;
    let sequence = 0;
    let now = new Date("2026-08-01T04:00:00.000Z");
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `${workspaceId}-${++sequence}` },
    };
    const works = new WorkService(repositories.works, dependencies);
    const licenses = new LicenseService(
      repositories.licenses,
      repositories.works,
      dependencies,
    );
    const documents = new LicenseDocumentService(
      repositories.licenses,
      repositories.works,
      repositories.licenseDocuments,
      {
        rendererVersion: "postgres-license-signature-v1",
        render: async (input: LicenseDocumentRenderInput) =>
          new TextEncoder().encode(
            canonicalLicenseAcceptanceValue(input),
          ),
      },
      dependencies,
    );
    const signatures = new LicenseSignatureEnvelopeService(
      repositories.licenseSignatureEnvelopes,
      repositories.licenses,
      documents,
      {
        providerId: "postgres-signature-provider",
        async createEnvelope(input) {
          return {
            providerEnvelopeId: `provider-${input.clientEnvelopeId}`,
            status: "sent" as const,
          };
        },
      },
      dependencies,
    );
    const work = await works.create({
      title: "PostgreSQL 전자서명 작품",
      workspaceId,
    });
    const license = await licenses.create({
      buyerEmail: "postgres-signer@example.com",
      buyerName: "PostgreSQL 서명자",
      createdBySubject: "artist-signature",
      terms: {
        allowAiTraining: false,
        allowMerchandise: false,
        allowModification: false,
        allowRedistribution: false,
        allowSublicensing: false,
        amountMicros: "3000000",
        creditRequired: true,
        currency: "KRW",
        exclusive: false,
        media: ["웹"],
        paymentStatus: "paid",
        territories: ["KR"],
        usageType: "commercial",
      },
      validFrom: "2026-08-01T00:00:00.000Z",
      validUntil: "2026-09-01T00:00:00.000Z",
      workId: work.id,
      workspaceId,
    });
    await licenses.changeStatus(
      workspaceId,
      license.id,
      { status: "issued" },
      "artist-signature",
    );
    const envelope = await signatures.create(
      workspaceId,
      license.id,
      "artist-signature",
    );
    now = new Date("2026-08-02T04:00:00.000Z");
    const webhook = {
      completedDocumentSha256: "c".repeat(64),
      completionProofId: "postgres-completion-proof-1",
      envelopeId: envelope.id,
      eventId: "postgres-provider-event-1",
      occurredAt: now.toISOString(),
      payloadSha256: "d".repeat(64),
      provider: "postgres-signature-provider",
      providerEnvelopeId: envelope.providerEnvelopeId,
      signerEmail: "postgres-signer@example.com",
      signerName: "PostgreSQL 서명자",
      status: "completed" as const,
      workspaceId,
    };
    const completed = await signatures.processWebhook(webhook);
    const duplicate = await signatures.processWebhook(webhook);
    const accepted = await licenses.get(workspaceId, license.id);
    const events = await pool.query<{
      applied: boolean;
      provider_event_id: string;
    }>(
      `SELECT applied, provider_event_id
       FROM license_signature_envelope_events
       WHERE workspace_id = $1 AND envelope_id = $2`,
      [workspaceId, envelope.id],
    );
    const outbox = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM outbox_events
       WHERE workspace_id = $1 AND aggregate_id = $2
       ORDER BY occurred_at, id`,
      [workspaceId, license.id],
    );

    expect(completed).toEqual({
      duplicate: false,
      envelopeId: envelope.id,
      status: "completed",
    });
    expect(duplicate).toEqual({
      duplicate: true,
      envelopeId: envelope.id,
      status: "completed",
    });
    expect(accepted).toMatchObject({
      acceptedAt: now.toISOString(),
      acceptedBySubject: `license-signature-envelope:${envelope.id}`,
      status: "accepted",
    });
    expect(events.rows).toEqual([
      { applied: true, provider_event_id: "postgres-provider-event-1" },
    ]);
    expect(outbox.rows.map((row) => row.event_type)).toContain(
      "license.signature.completed",
    );
    expect(
      await repositories.licenseSignatureEnvelopes.findById(
        "another-workspace",
        envelope.id,
      ),
    ).toBeNull();
    await expect(
      pool.query(
        `UPDATE license_signature_envelopes
         SET updated_at = updated_at
         WHERE id = $1`,
        [envelope.id],
      ),
    ).rejects.toThrow("terminal license signature envelope is immutable");
    await expect(
      pool.query(
        `UPDATE license_signature_envelope_events
         SET received_at = received_at
         WHERE provider_event_id = $1`,
        [webhook.eventId],
      ),
    ).rejects.toThrow("license signature envelope events are immutable");
  });

  it("executes policy-scoped workspace deletion while retaining licensed works", async () => {
    const repositories = createPostgresRepositories(pool);
    let now = new Date("2026-08-01T03:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `workspace-deletion-${++sequence}-${randomUUID()}` },
    };
    const workspaceService = new WorkspaceService(
      repositories.workspaces,
      dependencies,
    );
    const workspace = await workspaceService.create({
      name: "PostgreSQL 삭제 작업공간",
      subject: "deletion-owner",
    });
    const works = new WorkService(repositories.works, dependencies);
    const retainedWork = await works.create({
      title: "계약 보존 작품",
      workspaceId: workspace.id,
    });
    const deletableWork = await works.create({
      title: "삭제 대상 작품",
      workspaceId: workspace.id,
    });
    const deletionRunRepository =
      new PostgresMonitoringRunRepository(pool);
    const deletionRun = await deletionRunRepository.claim({
      id: `deletion-run-${randomUUID()}`,
      idempotencyKey: "deletion-billing-run",
      provider: "deletion-billing-provider",
      reclaimBefore: "2026-08-01T02:55:00.000Z",
      startedAt: now.toISOString(),
      trigger: "manual",
      workId: deletableWork.id,
      workspaceId: workspace.id,
    });
    if (!deletionRun.acquired) {
      throw new Error("삭제 검증용 모니터링 실행을 획득하지 못했습니다.");
    }
    const deletionCallRepository =
      new PostgresMonitoringProviderCallRepository(pool);
    const deletionCallId = `deletion-call-${randomUUID()}`;
    await deletionCallRepository.start({
      id: deletionCallId,
      monitoringRunId: deletionRun.run.id,
      provider: "deletion-billing-provider",
      requestedUnits: 1,
      startedAt: now.toISOString(),
      status: "started",
      unitType: "billing-deletion-test",
      updatedAt: now.toISOString(),
      workId: deletableWork.id,
      workspaceId: workspace.id,
    });
    await deletionCallRepository.finish(
      workspace.id,
      deletionCallId,
      {
        finishedAt: now.toISOString(),
        providerRequestId: "deletion-provider-request-1",
        status: "succeeded",
        updatedAt: now.toISOString(),
      },
    );
    const deletionBillingImportService =
      new MonitoringProviderBillingImportService(
        repositories.monitoringProviderCalls,
        repositories.monitoringProviderBilling,
        repositories.monitoringProviderBillingImports,
        dependencies,
      );
    const deletionBillingImport =
      await deletionBillingImportService.importExport(
        workspace.id,
        "deletion-owner",
        {
          periodEndedAt: "2026-08-01T23:59:59.999Z",
          periodStartedAt: "2026-08-01T00:00:00.000Z",
          provider: "deletion-billing-provider",
          rows: [
            {
              amountMicros: "1000",
              billableUnits: 1,
              currency: "KRW",
              providerReference: "deletion-invoice-line-1",
              providerRequestId: "deletion-provider-request-1",
            },
          ],
          sourceReference: "deletion-invoice.csv",
          sourceSha256: "c".repeat(64),
        },
      );
    const deletionBillingSourceKey =
      monitoringProviderBillingSourceObjectKey({
        provider: deletionBillingImport.record.provider,
        sha256: deletionBillingImport.record.sourceSha256,
        workspaceId: workspace.id,
      });
    await repositories.monitoringProviderBillingSources.save({
      archivedAt: "2026-08-09T00:00:00.000Z",
      contentType: "text/csv",
      importId: deletionBillingImport.record.id,
      objectKey: deletionBillingSourceKey,
      sha256: deletionBillingImport.record.sourceSha256,
      sizeBytes: 10,
      workspaceId: workspace.id,
    });
    const deletionBillingFetchConfiguration = {
      createdAt: "2026-08-09T00:00:00.000Z",
      createdBySubject: "deletion-owner",
      enabled: true,
      endpointUrl: "https://deletion-billing.example/v1/export",
      id: `deletion-billing-fetch-configuration-${randomUUID()}`,
      intervalMs: 86_400_000,
      lookbackMs: 86_400_000,
      provider: "deletion-billing-provider",
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBySubject: "deletion-owner",
      workspaceId: workspace.id,
    };
    await repositories.monitoringProviderBillingFetch.createConfiguration(
      deletionBillingFetchConfiguration,
    );
    const deletionBillingFetchClaim =
      await repositories.monitoringProviderBillingFetch.claimRun({
        configuration: deletionBillingFetchConfiguration,
        id: `deletion-billing-fetch-run-${randomUUID()}`,
        periodEndedAt: "2026-08-01T23:59:59.999Z",
        periodStartedAt: "2026-08-01T00:00:00.000Z",
        reclaimBefore: "2026-08-09T00:00:00.000Z",
        retryBefore: "2026-08-09T00:00:00.000Z",
        startedAt: "2026-08-09T00:01:00.000Z",
      });
    if (!deletionBillingFetchClaim.acquired) {
      throw new Error("삭제 검증용 청구 fetch 실행을 획득하지 못했습니다.");
    }
    await repositories.monitoringProviderBillingFetch.completeRun({
      attemptCount: deletionBillingFetchClaim.run.attemptCount,
      billingImportId: deletionBillingImport.record.id,
      finishedAt: "2026-08-09T00:01:01.000Z",
      runId: deletionBillingFetchClaim.run.id,
      workspaceId: workspace.id,
    });
    await deletionBillingImportService.importExport(
      workspace.id,
      "deletion-owner",
      {
        periodEndedAt: "2026-08-02T23:59:59.999Z",
        periodStartedAt: "2026-08-02T00:00:00.000Z",
        provider: "manual-billing-provider",
        rows: [
          {
            amountMicros: "2000",
            billableUnits: 2,
            currency: "KRW",
            providerReference: "manual-invoice-line-1",
          },
        ],
        sourceReference: "manual-invoice.csv",
        sourceSha256: "d".repeat(64),
      },
    );
    const vaultStore = new InMemoryVaultObjectStore();
    const vault = new VaultService(
      repositories.works,
      repositories.vaultFiles,
      vaultStore,
      dependencies,
    );
    await vault.createUpload({
      clientSha256: "a".repeat(64),
      contentType: "image/png",
      fileKind: "source",
      fileName: "retained.png",
      sizeBytes: 10,
      workId: retainedWork.id,
      workspaceId: workspace.id,
    });
    await vault.createUpload({
      clientSha256: "b".repeat(64),
      contentType: "image/png",
      fileKind: "source",
      fileName: "deleted.png",
      sizeBytes: 10,
      workId: deletableWork.id,
      workspaceId: workspace.id,
    });
    const licenseService = new LicenseService(
      repositories.licenses,
      repositories.works,
      dependencies,
    );
    const license = await licenseService.create({
      buyerName: "계약 보존 구매자",
      createdBySubject: "deletion-owner",
      terms: {
        allowAiTraining: false,
        allowMerchandise: false,
        allowModification: false,
        allowRedistribution: false,
        allowSublicensing: false,
        amountMicros: "1000000",
        creditRequired: true,
        currency: "KRW",
        exclusive: false,
        media: ["웹"],
        paymentStatus: "paid",
        territories: ["KR"],
        usageType: "commercial",
      },
      validFrom: "2026-07-01T00:00:00.000Z",
      validUntil: "2026-09-01T00:00:00.000Z",
      workId: retainedWork.id,
      workspaceId: workspace.id,
    });
    await licenseService.changeStatus(
      workspace.id,
      license.id,
      { status: "issued" },
      "deletion-owner",
    );
    const deletedObjectKeys: string[] = [];
    const deletionService = new WorkspaceDeletionService(
      repositories.workspaces,
      repositories.workspaceDeletions,
      {
        monitoring_billing_source: {
          deleteObject: async (objectKey) => {
            deletedObjectKeys.push(objectKey);
          },
        },
        vault_source: {
          deleteObject: async (objectKey) => {
            deletedObjectKeys.push(objectKey);
          },
        },
      },
      dependencies,
    );
    const scheduled = await deletionService.request(
      workspace.id,
      "deletion-owner",
      workspace.id,
    );
    const files = await repositories.vaultFiles.findAllByWork(
      workspace.id,
      deletableWork.id,
    );
    now = new Date("2026-08-09T03:00:00.000Z");
    const completed = await deletionService.execute(
      workspace.id,
      scheduled.id,
      "deletion-owner",
    );
    const remainingWorks = await repositories.works.findAllByWorkspace(
      workspace.id,
    );
    const workspaceAfter = await repositories.workspaces.findById(workspace.id);
    const events = await pool.query<{ event_type: string }>(
      `
        SELECT event_type FROM outbox_events
        WHERE workspace_id = $1 AND aggregate_id = $2
        ORDER BY occurred_at ASC, id ASC
      `,
      [workspace.id, scheduled.id],
    );

    expect(scheduled).toMatchObject({
      inventory: {
        deletableObjects: 2,
        deletableWorks: 1,
        retainedObjects: 1,
        retainedWorks: 1,
      },
      retentionExceptions: [
        expect.objectContaining({ reason: "accepted_or_issued_license" }),
      ],
      status: "scheduled",
    });
    expect(completed.status).toBe("completed");
    expect(deletedObjectKeys).toEqual([
      deletionBillingSourceKey,
      files[0]!.objectKey,
    ]);
    await expect(
      repositories.monitoringProviderBillingImports.findAll({
        limit: 10,
        workspaceId: workspace.id,
      }),
    ).resolves.toEqual([]);
    await expect(
      repositories.monitoringProviderBillingFetch.findAllConfigurations(
        workspace.id,
      ),
    ).resolves.toEqual([]);
    await expect(
      repositories.monitoringProviderBillingFetch.findRuns(
        workspace.id,
        10,
      ),
    ).resolves.toEqual([]);
    expect(remainingWorks.map((work) => work.id)).toEqual([retainedWork.id]);
    expect(workspaceAfter).toMatchObject({ status: "deleted" });
    expect(
      await repositories.workspaces.findMembership(
        workspace.id,
        "deletion-owner",
      ),
    ).toBeNull();
    expect(
      await deletionService.get(workspace.id, scheduled.id, "deletion-owner"),
    ).toEqual(completed);
    expect(events.rows.map((row) => row.event_type)).toEqual([
      "workspace.deletion.requested",
      "workspace.deletion.started",
      "workspace.deletion.completed",
    ]);
    expect(
      await repositories.workspaceDeletions.findById(
        "another-workspace",
        scheduled.id,
      ),
    ).toBeNull();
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
            search: async (asset, context) => {
              context?.onProviderRequestId?.(
                "integration-provider-request-1",
              );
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
      providerRequestId: "integration-provider-request-1",
      to: "2026-07-26T23:59:59.999Z",
      workId: work.id,
      workspaceId,
    });

    if (!providerCalls[0]) {
      throw new Error("청구 대조 공급자 호출을 찾지 못했습니다.");
    }

    const billingImportService = new MonitoringProviderBillingImportService(
      repositories.monitoringProviderCalls,
      repositories.monitoringProviderBilling,
      repositories.monitoringProviderBillingImports,
      dependencies,
    );
    const billingImport = await billingImportService.importExport(
      workspaceId,
      "integration-owner",
      {
        periodEndedAt: "2026-07-26T23:59:59.999Z",
        periodStartedAt: "2026-07-26T00:00:00.000Z",
        provider: "integration-web-detection",
        rows: [
          {
            amountMicros: "2200",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-import-line-1",
            providerRequestId: "integration-provider-request-1",
          },
          {
            amountMicros: "300",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-import-line-unmatched",
            providerRequestId: "missing-provider-request",
          },
        ],
        sourceReference: "integration-invoice.csv",
        sourceSha256: "c".repeat(64),
      },
    );
    const retriedBillingImport = await billingImportService.importExport(
      workspaceId,
      "another-owner",
      {
        periodEndedAt: "2026-07-26T23:59:59.999Z",
        periodStartedAt: "2026-07-26T00:00:00.000Z",
        provider: "integration-web-detection",
        rows: [
          {
            amountMicros: "2200",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-import-line-1",
            providerRequestId: "integration-provider-request-1",
          },
          {
            amountMicros: "300",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-import-line-unmatched",
            providerRequestId: "missing-provider-request",
          },
        ],
        sourceReference: "integration-invoice.csv",
        sourceSha256: "c".repeat(64),
      },
    );
    const billingSourceRecord = {
      archivedAt: "2026-07-26T00:00:00.000Z",
      contentType: "text/csv",
      importId: billingImport.record.id,
      objectKey: monitoringProviderBillingSourceObjectKey({
        provider: billingImport.record.provider,
        sha256: billingImport.record.sourceSha256,
        workspaceId,
      }),
      sha256: billingImport.record.sourceSha256,
      sizeBytes: 128,
      workspaceId,
    };
    const billingSource =
      await repositories.monitoringProviderBillingSources.save(
        billingSourceRecord,
      );
    const retriedBillingSource =
      await repositories.monitoringProviderBillingSources.save({
        ...billingSourceRecord,
        archivedAt: "2026-07-26T00:01:00.000Z",
      });
    const billingFetchConfigurationService =
      new MonitoringProviderBillingFetchConfigurationService(
        repositories.monitoringProviderBillingFetch,
        dependencies,
      );
    const billingFetchConfiguration =
      await billingFetchConfigurationService.create(
        workspaceId,
        "integration-owner",
        {
          authSecretReference: "env:INTEGRATION_BILLING_TOKEN",
          endpointUrl: "https://billing.integration.example/v1/export",
          intervalMs: 86_400_000,
          provider: "integration-web-detection",
        },
      );
    const secondaryBillingFetchConfiguration = {
      ...billingFetchConfiguration,
      id: `${billingFetchConfiguration.id}-z`,
      provider: "integration-web-detection-secondary",
    };
    await repositories.monitoringProviderBillingFetch.createConfiguration(
      secondaryBillingFetchConfiguration,
    );
    const rotatedBillingFetchConfigurations =
      await repositories.monitoringProviderBillingFetch.findEnabledConfigurations(
        1_000,
        {
          configurationId: billingFetchConfiguration.id,
          workspaceId,
        },
      );
    expect(
      rotatedBillingFetchConfigurations.findIndex(
        (configuration) =>
          configuration.id === secondaryBillingFetchConfiguration.id,
      ),
    ).toBeLessThan(
      rotatedBillingFetchConfigurations.findIndex(
        (configuration) => configuration.id === billingFetchConfiguration.id,
      ),
    );
    const claimedBillingFetch =
      await repositories.monitoringProviderBillingFetch.claimRun({
        configuration: billingFetchConfiguration,
        id: `${workspaceId}-billing-fetch-run`,
        periodEndedAt: "2026-07-26T23:59:59.999Z",
        periodStartedAt: "2026-07-26T00:00:00.000Z",
        reclaimBefore: "2026-07-26T00:00:00.000Z",
        retryBefore: "2026-07-26T00:00:00.000Z",
        startedAt: "2026-07-27T00:00:00.000Z",
      });
    if (!claimedBillingFetch.acquired) {
      throw new Error("청구 fetch 통합 실행을 claim하지 못했습니다.");
    }
    const failedBillingFetch =
      await repositories.monitoringProviderBillingFetch.failRun({
        attemptCount: claimedBillingFetch.run.attemptCount,
        errorCode: "provider_rejected",
        failedAt: "2026-07-27T00:00:01.000Z",
        runId: claimedBillingFetch.run.id,
        workspaceId,
      });
    const delayedBillingFetch =
      await repositories.monitoringProviderBillingFetch.claimRun({
        configuration: billingFetchConfiguration,
        id: `${workspaceId}-billing-fetch-retry-delayed`,
        periodEndedAt: "2026-07-26T23:59:59.999Z",
        periodStartedAt: "2026-07-26T00:00:00.000Z",
        reclaimBefore: "2026-07-27T00:00:00.000Z",
        retryBefore: "2026-07-27T00:00:00.000Z",
        startedAt: "2026-07-27T00:01:00.000Z",
      });
    const retriedBillingFetch =
      await repositories.monitoringProviderBillingFetch.claimRun({
        configuration: billingFetchConfiguration,
        id: `${workspaceId}-billing-fetch-retry`,
        periodEndedAt: "2026-07-26T23:59:59.999Z",
        periodStartedAt: "2026-07-26T00:00:00.000Z",
        reclaimBefore: "2026-07-27T00:00:00.000Z",
        retryBefore: "2026-07-27T00:00:01.000Z",
        startedAt: "2026-07-27T00:15:01.000Z",
      });
    if (!retriedBillingFetch.acquired) {
      throw new Error("실패한 청구 fetch 실행을 재claim하지 못했습니다.");
    }
    await expect(
      repositories.monitoringProviderBillingFetch.failRun({
        attemptCount: claimedBillingFetch.run.attemptCount,
        errorCode: "stale_attempt",
        failedAt: "2026-07-27T00:15:01.500Z",
        runId: retriedBillingFetch.run.id,
        workspaceId,
      }),
    ).rejects.toThrow(
      "running 청구 fetch 실행을 실패 처리할 수 없습니다.",
    );
    const completedBillingFetch =
      await repositories.monitoringProviderBillingFetch.completeRun({
        attemptCount: retriedBillingFetch.run.attemptCount,
        billingImportId: billingImport.record.id,
        finishedAt: "2026-07-27T00:15:02.000Z",
        runId: retriedBillingFetch.run.id,
        workspaceId,
      });

    expect(billingImport).toMatchObject({
      created: true,
      record: {
        matchedRowCount: 1,
        rowCount: 2,
        unmatchedRowCount: 1,
      },
      rows: [
        {
          matchReason: "exact_request_id",
          matchedCallId: providerCalls[0].id,
        },
        {
          matchReason: "no_matching_call",
          matchStatus: "unmatched",
        },
      ],
    });
    expect(retriedBillingImport).toMatchObject({
      created: false,
      record: { id: billingImport.record.id },
    });
    expect(billingSource).toEqual({
      created: true,
      record: billingSourceRecord,
    });
    expect(retriedBillingSource).toEqual({
      created: false,
      record: billingSourceRecord,
    });
    expect(failedBillingFetch).toMatchObject({
      attemptCount: 1,
      errorCode: "provider_rejected",
      lastFailureCode: "provider_rejected",
      status: "failed",
    });
    expect(delayedBillingFetch).toMatchObject({
      acquired: false,
      reason: "retry_delayed",
    });
    expect(completedBillingFetch).toMatchObject({
      attemptCount: 2,
      billingImportId: billingImport.record.id,
      lastFailureCode: "provider_rejected",
      status: "succeeded",
    });
    await expect(
      billingFetchConfigurationService.runs(
        workspaceId,
        10,
        billingFetchConfiguration.id,
      ),
    ).resolves.toEqual([completedBillingFetch]);
    await repositories.monitoringProviderBillingFetch.updateConfiguration({
      ...billingFetchConfiguration,
      endpointUrl: "https://billing.integration.example/v2/export",
      updatedAt: "2026-07-27T00:16:00.000Z",
      updatedBySubject: "integration-admin",
    });
    await expect(
      repositories.monitoringProviderBillingFetch.claimRun({
        configuration: billingFetchConfiguration,
        id: `${workspaceId}-billing-fetch-stale-configuration`,
        periodEndedAt: "2026-07-27T23:59:59.999Z",
        periodStartedAt: "2026-07-27T00:00:00.000Z",
        reclaimBefore: "2026-07-27T00:00:00.000Z",
        retryBefore: "2026-07-27T00:00:00.000Z",
        startedAt: "2026-07-28T00:00:00.000Z",
      }),
    ).resolves.toEqual({
      acquired: false,
      reason: "configuration_changed",
    });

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
    const correctedBillingRecord = await billingService.correct(
      workspaceId,
      providerCalls[0].id,
      "integration-admin",
      "integration-correction-1",
      {
        amountMicros: "2300",
        billableUnits: 2,
        correctionReason: "공급자 청구서 수정본 반영",
        currency: "KRW",
        providerReference: "invoice-line-integration-1-revised",
        status: "billed",
      },
    );
    const retriedBillingCorrection = await billingService.correct(
      workspaceId,
      providerCalls[0].id,
      "another-admin",
      "integration-correction-1",
      {
        amountMicros: "2300",
        billableUnits: 2,
        correctionReason: "공급자 청구서 수정본 반영",
        currency: "KRW",
        providerReference: "invoice-line-integration-1-revised",
        status: "billed",
      },
    );
    const concurrentBillingCorrections = await Promise.all([
      billingService.correct(
        workspaceId,
        providerCalls[0].id,
        "integration-admin-a",
        "integration-correction-2",
        {
          amountMicros: "2300",
          billableUnits: 2,
          correctionReason: "동시 정정 A",
          currency: "KRW",
          status: "billed",
        },
      ),
      billingService.correct(
        workspaceId,
        providerCalls[0].id,
        "integration-admin-b",
        "integration-correction-3",
        {
          amountMicros: "2300",
          billableUnits: 2,
          correctionReason: "동시 정정 B",
          currency: "KRW",
          status: "billed",
        },
      ),
    ]);
    const billingHistory = await billingService.history(
      workspaceId,
      providerCalls[0].id,
    );
    const immutableBillingClient = await pool.connect();

    try {
      await immutableBillingClient.query("BEGIN");
      await immutableBillingClient.query(
        "SELECT set_config('app.workspace_id', $1, true)",
        [workspaceId],
      );
      await immutableBillingClient.query(
        "SAVEPOINT immutable_billing_record",
      );
      await expect(
        immutableBillingClient.query(
          `
            UPDATE monitoring_provider_billing_records
            SET note = $1
            WHERE workspace_id = $2 AND id = $3
          `,
          ["변경 금지", workspaceId, billingHistory[0]?.id],
        ),
      ).rejects.toThrow("provider billing records are immutable");
      await immutableBillingClient.query(
        "ROLLBACK TO SAVEPOINT immutable_billing_record",
      );
      await immutableBillingClient.query(
        "SAVEPOINT immutable_billing_import",
      );
      await expect(
        immutableBillingClient.query(
          `
            UPDATE monitoring_provider_billing_imports
            SET source_reference = $1
            WHERE workspace_id = $2 AND id = $3
          `,
          ["변경 금지", workspaceId, billingImport.record.id],
        ),
      ).rejects.toThrow("provider billing imports are immutable");
      await immutableBillingClient.query(
        "ROLLBACK TO SAVEPOINT immutable_billing_import",
      );
      await immutableBillingClient.query(
        "SAVEPOINT immutable_billing_source",
      );
      await expect(
        immutableBillingClient.query(
          `
            UPDATE monitoring_provider_billing_sources
            SET content_type = $1
            WHERE workspace_id = $2 AND import_id = $3
          `,
          ["application/json", workspaceId, billingImport.record.id],
        ),
      ).rejects.toThrow("provider billing source records are immutable");
      await immutableBillingClient.query(
        "ROLLBACK TO SAVEPOINT immutable_billing_source",
      );
      await immutableBillingClient.query(
        "SAVEPOINT immutable_billing_fetch_configuration",
      );
      await expect(
        immutableBillingClient.query(
          `
            UPDATE monitoring_provider_billing_fetch_configurations
            SET provider = $1
            WHERE workspace_id = $2 AND id = $3
          `,
          ["changed-provider", workspaceId, billingFetchConfiguration.id],
        ),
      ).rejects.toThrow(
        "provider billing fetch configuration identity is immutable",
      );
      await immutableBillingClient.query(
        "ROLLBACK TO SAVEPOINT immutable_billing_fetch_configuration",
      );
      await immutableBillingClient.query(
        "SAVEPOINT immutable_billing_fetch_run",
      );
      await expect(
        immutableBillingClient.query(
          `
            UPDATE monitoring_provider_billing_fetch_runs
            SET attempt_count = attempt_count + 1
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, completedBillingFetch.id],
        ),
      ).rejects.toThrow(
        "provider billing fetch succeeded runs are immutable",
      );
      await immutableBillingClient.query(
        "ROLLBACK TO SAVEPOINT immutable_billing_fetch_run",
      );
      await immutableBillingClient.query("COMMIT");
    } finally {
      immutableBillingClient.release();
    }
    const billingSourceRlsRole = await pool.query<{ rolsuper: boolean }>(
      "SELECT rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    if (billingSourceRlsRole.rows[0]?.rolsuper === true) {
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
        `GRANT SELECT ON monitoring_provider_billing_sources,
          monitoring_provider_billing_fetch_configurations,
          monitoring_provider_billing_fetch_runs
          TO artist_guild_rls_test`,
      );
      const billingSourceRlsClient = await pool.connect();
      try {
        await billingSourceRlsClient.query("BEGIN");
        await billingSourceRlsClient.query(
          "SET LOCAL ROLE artist_guild_rls_test",
        );
        await billingSourceRlsClient.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          ["another-workspace"],
        );
        const hiddenBillingSource = await billingSourceRlsClient.query(
          `
            SELECT import_id
            FROM monitoring_provider_billing_sources
            WHERE import_id = $1
          `,
          [billingImport.record.id],
        );
        const hiddenBillingFetchConfiguration =
          await billingSourceRlsClient.query(
            `
              SELECT id
              FROM monitoring_provider_billing_fetch_configurations
              WHERE id = $1
            `,
            [billingFetchConfiguration.id],
          );
        await billingSourceRlsClient.query(
          "SELECT set_config('app.workspace_id', $1, true)",
          [workspaceId],
        );
        const visibleBillingSource =
          await billingSourceRlsClient.query<{ import_id: string }>(
            `
              SELECT import_id
              FROM monitoring_provider_billing_sources
              WHERE import_id = $1
            `,
            [billingImport.record.id],
          );
        const visibleBillingFetchConfiguration =
          await billingSourceRlsClient.query<{ id: string }>(
            `
              SELECT id
              FROM monitoring_provider_billing_fetch_configurations
              WHERE id = $1
            `,
            [billingFetchConfiguration.id],
          );
        expect(hiddenBillingSource.rows).toEqual([]);
        expect(hiddenBillingFetchConfiguration.rows).toEqual([]);
        expect(visibleBillingSource.rows).toEqual([
          { import_id: billingImport.record.id },
        ]);
        expect(visibleBillingFetchConfiguration.rows).toEqual([
          { id: billingFetchConfiguration.id },
        ]);
        await billingSourceRlsClient.query("COMMIT");
      } catch (error) {
        await billingSourceRlsClient.query("ROLLBACK");
        throw error;
      } finally {
        billingSourceRlsClient.release();
      }
    }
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
      revisionNumber: 1,
      status: "billed",
    });
    expect(correctedBillingRecord).toMatchObject({
      amountMicros: "2300",
      billableUnits: 2,
      correctionReason: "공급자 청구서 수정본 반영",
      idempotencyKey: "integration-correction-1",
      revisionNumber: 2,
      status: "billed",
      supersedesBillingRecordId: billingRecord.id,
    });
    expect(retriedBillingCorrection).toEqual(correctedBillingRecord);
    expect(
      concurrentBillingCorrections
        .map((record) => record.revisionNumber)
        .sort((left, right) => left - right),
    ).toEqual([3, 4]);
    expect(
      billingHistory.map((record) => record.revisionNumber),
    ).toEqual([4, 3, 2, 1]);
    expect(billingHistory[2]).toEqual(correctedBillingRecord);
    expect(billingHistory[3]).toEqual(billingRecord);
    expect(providerCalls[0]).toMatchObject({
      providerRequestId: "integration-provider-request-1",
    });
    expect(reconciledProviderCalls).toEqual([
      expect.objectContaining({
        billing: expect.objectContaining({
          id: billingHistory[0]?.id,
          revisionNumber: 4,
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
              amountMicros: "2300",
              billableUnits: 2,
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
    const licensing = new LicenseService(
      repositories.licenses,
      repositories.works,
      {
        clock: {
          now: () => new Date("2026-07-26T00:00:00.000Z"),
        },
        ids: {
          next: () => `rls-license-${++sequence}-${randomUUID()}`,
        },
      },
    );
    const licenseTerms = {
      allowAiTraining: false,
      allowMerchandise: false,
      allowModification: false,
      allowRedistribution: false,
      allowSublicensing: false,
      amountMicros: "0",
      creditRequired: true,
      currency: "KRW",
      exclusive: false,
      media: ["웹"],
      paymentStatus: "waived" as const,
      territories: ["KR"],
      usageType: "commercial" as const,
    };
    const licenseA = await licensing.create({
      buyerName: "작업공간 A 구매자",
      createdBySubject: "owner-a",
      domains: [
        { domain: "license-a.example", includeSubdomains: false },
      ],
      terms: licenseTerms,
      validFrom: "2026-07-01T00:00:00.000Z",
      validUntil: "2027-07-01T00:00:00.000Z",
      workId: workA.id,
      workspaceId: workspaceA,
    });
    const licenseB = await licensing.create({
      buyerName: "작업공간 B 구매자",
      createdBySubject: "owner-b",
      domains: [
        { domain: "license-b.example", includeSubdomains: false },
      ],
      terms: licenseTerms,
      validFrom: "2026-07-01T00:00:00.000Z",
      validUntil: "2027-07-01T00:00:00.000Z",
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
      await pool.query(
        "GRANT SELECT, UPDATE ON licenses TO artist_guild_rls_test",
      );
      await pool.query(
        "GRANT SELECT, UPDATE ON license_domains TO artist_guild_rls_test",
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
      const visibleLicensesFromA = await client.query<{
        id: string;
        workspace_id: string;
      }>(
        `
          SELECT id, workspace_id
          FROM licenses
          WHERE id = ANY($1::text[])
          ORDER BY id
        `,
        [[licenseA.id, licenseB.id]],
      );
      const crossTenantLicenseUpdate = await client.query(
        `
          UPDATE licenses
          SET buyer_name = $1
          WHERE id = $2
        `,
        ["변경되면 안 됨", licenseB.id],
      );
      const visibleLicenseDomainsFromA = await client.query<{
        domain: string;
        license_id: string;
        workspace_id: string;
      }>(
        `
          SELECT workspace_id, license_id, domain
          FROM license_domains
          WHERE license_id = ANY($1::text[])
          ORDER BY license_id
        `,
        [[licenseA.id, licenseB.id]],
      );
      const crossTenantLicenseDomainUpdate = await client.query(
        `
          UPDATE license_domains
          SET include_subdomains = true
          WHERE license_id = $1
        `,
        [licenseB.id],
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
      expect(visibleLicensesFromA.rows).toEqual([
        { id: licenseA.id, workspace_id: workspaceA },
      ]);
      expect(crossTenantLicenseUpdate.rowCount).toBe(0);
      expect(visibleLicenseDomainsFromA.rows).toEqual([
        {
          domain: "license-a.example",
          license_id: licenseA.id,
          workspace_id: workspaceA,
        },
      ]);
      expect(crossTenantLicenseDomainUpdate.rowCount).toBe(0);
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
