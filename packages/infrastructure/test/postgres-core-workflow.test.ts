import { randomUUID } from "node:crypto";

import {
  CaseService,
  MonitoringService,
  WorkService,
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
  });
});
