import { createHash } from "node:crypto";

import type {
  CreateVaultUploadResponse,
  DetectionResponse,
  MonitoringAllowlistEntryResponse,
  MonitoringRunResponse,
  ReclassifyMonitoringAllowlistEntryResponse,
  RightsCaseResponse,
  WorkResponse,
} from "@artist-guild/contracts";
import { InMemoryMonitoringRunQueryRepository } from "@artist-guild/infrastructure";
import { afterEach, describe, expect, it } from "vitest";

import { createAppContext } from "../src/app-context.js";
import { createServer } from "../src/server.js";

const apps: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("API server", () => {
  it("reports health", async () => {
    const app = createServer();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      service: "artist-guild-api",
      status: "ok",
    });
  });

  it("creates and lists works inside a workspace", async () => {
    const app = createServer();
    apps.push(app);
    const headers = { "x-workspace-id": "workspace-a" };

    const created = await app.inject({
      body: { description: "첫 작품", title: "봄의 초상" },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: "/v1/works",
    });

    expect(created.statusCode).toBe(201);
    expect(created.json<WorkResponse>()).toMatchObject({
      status: "draft",
      title: "봄의 초상",
      workspaceId: "workspace-a",
    });
    expect(listed.json()).toMatchObject({
      items: [expect.objectContaining({ title: "봄의 초상" })],
      nextCursor: null,
    });
  });

  it("requires an explicit workspace", async () => {
    const app = createServer();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/works",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: "workspace_header_required",
    });
  });

  it("runs the detection review and case lifecycle", async () => {
    const app = createServer();
    apps.push(app);
    const headers = { "x-workspace-id": "workspace-core" };
    const createdWork = await app.inject({
      body: { title: "권리 관리 작품" },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const work = createdWork.json<WorkResponse>();

    const activated = await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const recorded = await app.inject({
      body: {
        matchType: "similar",
        provider: "provider-a",
        providerScore: 0.91,
        sourceUrl:
          "https://example.com/copied?utm_source=search",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const duplicate = await app.inject({
      body: {
        matchType: "exact",
        provider: "provider-a",
        sourceUrl: "https://example.com/copied",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const detection = recorded.json<DetectionResponse>();

    const reviewed = await app.inject({
      body: {
        note: "허용된 사용처와 일치하지 않음",
        status: "suspected_infringement",
      },
      headers,
      method: "PATCH",
      url: `/v1/detections/${detection.id}/review`,
    });
    const createdCase = await app.inject({
      body: {
        detectionId: detection.id,
        note: "사건 자료 검토 시작",
      },
      headers,
      method: "POST",
      url: "/v1/cases",
    });
    const rightsCase = createdCase.json<RightsCaseResponse>();
    const progressed = await app.inject({
      body: {
        note: "원본과 공개 이력 대조",
        status: "reviewing",
      },
      headers,
      method: "PATCH",
      url: `/v1/cases/${rightsCase.id}/status`,
    });

    expect(activated.json()).toMatchObject({ status: "active" });
    expect(recorded.statusCode).toBe(201);
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json()).toMatchObject({
      id: detection.id,
      matchType: "exact",
      occurrenceCount: 2,
    });
    expect(reviewed.json()).toMatchObject({
      reviewStatus: "suspected_infringement",
    });
    expect(createdCase.statusCode).toBe(201);
    expect(progressed.json()).toMatchObject({
      detectionId: detection.id,
      status: "reviewing",
      timeline: expect.arrayContaining([
        expect.objectContaining({ toStatus: "reviewing" }),
      ]),
    });
  });

  it("manages monitoring allowlist entries and auto-authorizes matching detections", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-workspace-id": "workspace-allowlist",
    };
    const createdWork = await app.inject({
      body: { title: "허용 목록 작품" },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const work = createdWork.json<WorkResponse>();

    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const created = await app.inject({
      body: {
        domain: "Licensed.Example",
        includeSubdomains: true,
        note: "공식 배포처",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/allowlist",
    });
    const entry =
      created.json<MonitoringAllowlistEntryResponse>();
    const duplicate = await app.inject({
      body: {
        domain: "licensed.example",
        includeSubdomains: true,
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/allowlist",
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/monitoring/allowlist?workId=${work.id}`,
    });
    const authorized = await app.inject({
      body: {
        matchType: "exact",
        provider: "provider-allowlist",
        sourceUrl:
          "https://cdn.licensed.example/copied-image",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const removed = await app.inject({
      headers,
      method: "DELETE",
      url: `/v1/monitoring/allowlist/${entry.id}`,
    });
    const pending = await app.inject({
      body: {
        matchType: "similar",
        provider: "provider-allowlist",
        sourceUrl:
          "https://other.licensed.example/another-image",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const replacement = await app.inject({
      body: {
        domain: "placeholder.example",
        note: "교체 전",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/allowlist",
    });
    const replacementEntry =
      replacement.json<MonitoringAllowlistEntryResponse>();
    const updated = await app.inject({
      body: {
        domain: "Licensed.Example",
        includeSubdomains: true,
        note: null,
      },
      headers,
      method: "PATCH",
      url: `/v1/monitoring/allowlist/${replacementEntry.id}`,
    });
    const reclassified = await app.inject({
      headers,
      method: "POST",
      url:
        `/v1/monitoring/allowlist/${replacementEntry.id}` +
        "/reclassify",
    });
    const detections = await app.inject({
      headers,
      method: "GET",
      url: `/v1/detections?workId=${work.id}`,
    });

    expect(created.statusCode).toBe(201);
    expect(entry).toMatchObject({
      domain: "licensed.example",
      includeSubdomains: true,
      note: "공식 배포처",
      workId: work.id,
      workspaceId: "workspace-allowlist",
    });
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json()).toMatchObject({ id: entry.id });
    expect(listed.json()).toMatchObject({
      items: [expect.objectContaining({ id: entry.id })],
      nextCursor: null,
    });
    expect(authorized.json()).toMatchObject({
      reviewNote:
        "허용 도메인 자동 판정: licensed.example",
      reviewStatus: "authorized",
    });
    expect(removed.statusCode).toBe(204);
    expect(pending.json()).toMatchObject({
      reviewStatus: "pending",
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      domain: "licensed.example",
      includeSubdomains: true,
      workId: work.id,
    });
    expect(updated.json()).not.toHaveProperty("note");
    expect(
      reclassified.json<ReclassifyMonitoringAllowlistEntryResponse>(),
    ).toEqual({
      authorized: 1,
      scanned: 1,
    });
    expect(detections.json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          id: pending.json<DetectionResponse>().id,
          reviewStatus: "authorized",
        }),
      ]),
    });
  });

  it("lists and summarizes monitoring run history within a workspace", async () => {
    const runs: MonitoringRunResponse[] = [
      {
        attemptCount: 1,
        derivativeFileId: "file-1",
        finishedAt: "2026-07-29T00:00:01.000Z",
        id: "run-completed",
        idempotencyKey: "event-completed",
        matchesReceived: 4,
        provider: "provider-a",
        recorded: 3,
        startedAt: "2026-07-29T00:00:00.000Z",
        status: "completed",
        trigger: "scheduled",
        updatedAt: "2026-07-29T00:00:01.000Z",
        workId: "work-1",
        workspaceId: "workspace-runs",
      },
      {
        attemptCount: 2,
        errorCode: "provider_execution_failed",
        finishedAt: "2026-07-29T00:01:03.000Z",
        id: "run-failed",
        idempotencyKey: "event-failed",
        provider: "provider-b",
        startedAt: "2026-07-29T00:01:00.000Z",
        status: "failed",
        trigger: "manual",
        updatedAt: "2026-07-29T00:01:03.000Z",
        workId: "work-1",
        workspaceId: "workspace-runs",
      },
      {
        attemptCount: 1,
        id: "run-other-workspace",
        idempotencyKey: "event-other",
        provider: "provider-a",
        startedAt: "2026-07-29T00:02:00.000Z",
        status: "running",
        trigger: "scheduled",
        updatedAt: "2026-07-29T00:02:00.000Z",
        workId: "work-2",
        workspaceId: "workspace-other",
      },
    ];
    const context = createAppContext({
      monitoringRunQueryRepository:
        new InMemoryMonitoringRunQueryRepository(runs),
    });
    const app = createServer({ context });
    apps.push(app);
    const headers = { "x-workspace-id": "workspace-runs" };
    const period =
      "from=2026-07-29T00%3A00%3A00.000Z&to=2026-07-29T01%3A00%3A00.000Z";

    const listed = await app.inject({
      headers,
      method: "GET",
      url:
        `/v1/monitoring/runs?${period}` +
        "&provider=provider-a&status=completed&limit=1",
    });
    const summary = await app.inject({
      headers,
      method: "GET",
      url: `/v1/monitoring/runs/summary?${period}&workId=work-1`,
    });
    const providerCalls = await app.inject({
      headers,
      method: "GET",
      url: `/v1/monitoring/provider-calls?${period}&workId=work-1`,
    });

    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      items: [runs[0]],
      nextCursor: null,
    });
    expect(summary.statusCode).toBe(200);
    expect(providerCalls.statusCode).toBe(200);
    expect(providerCalls.json()).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(summary.json()).toEqual({
      averageDurationMs: 2_000,
      matchesReceived: 4,
      period: {
        from: "2026-07-29T00:00:00.000Z",
        to: "2026-07-29T01:00:00.000Z",
      },
      providerCalls: {
        averageDurationMs: null,
        billing: {
          confirmedCosts: [],
          statusCounts: {
            billed: 0,
            notBilled: 0,
            unreconciled: 0,
          },
        },
        costEstimates: [],
        requestedUnits: 0,
        statusCounts: {
          failed: 0,
          started: 0,
          succeeded: 0,
        },
        total: 0,
        unpricedRequestedUnits: 0,
      },
      recorded: 3,
      statusCounts: {
        completed: 1,
        failed: 1,
        running: 0,
        skipped: 0,
      },
      total: 2,
    });
  });

  it("creates, receives and verifies a quarantined Vault file", async () => {
    const app = createServer();
    apps.push(app);
    const workspaceHeaders = {
      "x-workspace-id": "workspace-vault",
    };
    const createdWork = await app.inject({
      body: { title: "원본 보관 작품" },
      headers: workspaceHeaders,
      method: "POST",
      url: "/v1/works",
    });
    const work = createdWork.json<WorkResponse>();
    const bytes = Buffer.concat([
      Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]),
      Buffer.from("verified-image-bytes"),
    ]);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const createdUpload = await app.inject({
      body: {
        clientSha256: sha256,
        contentType: "image/png",
        fileKind: "source",
        fileName: "../원본.png",
        sizeBytes: bytes.byteLength,
      },
      headers: workspaceHeaders,
      method: "POST",
      url: `/v1/works/${work.id}/uploads`,
    });
    const upload =
      createdUpload.json<CreateVaultUploadResponse>();
    const transferred = await app.inject({
      headers: {
        "content-type": "application/octet-stream",
        ...workspaceHeaders,
      },
      method: "PUT",
      payload: bytes,
      url: upload.target.url,
    });
    const completed = await app.inject({
      headers: workspaceHeaders,
      method: "POST",
      url: `/v1/vault/uploads/${upload.file.id}/complete`,
    });
    const listed = await app.inject({
      headers: workspaceHeaders,
      method: "GET",
      url: `/v1/works/${work.id}/files`,
    });

    expect(createdUpload.statusCode).toBe(201);
    expect(upload.target).toMatchObject({
      headers: { "content-type": "application/octet-stream" },
      method: "PUT",
    });
    expect(transferred.statusCode).toBe(204);
    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toMatchObject({
      actualSizeBytes: bytes.byteLength,
      detectedContentType: "image/png",
      fileName: "원본.png",
      sha256,
      status: "quarantined",
    });
    expect(completed.json()).not.toHaveProperty("objectKey");
    expect(listed.json()).toMatchObject({
      items: [
        expect.objectContaining({
          id: upload.file.id,
          status: "quarantined",
        }),
      ],
      nextCursor: null,
    });
  });

  it("rejects a file whose signature differs from its declared MIME", async () => {
    const app = createServer();
    apps.push(app);
    const workspaceHeaders = {
      "x-workspace-id": "workspace-vault-signature",
    };
    const createdWork = await app.inject({
      body: { title: "시그니처 검사 작품" },
      headers: workspaceHeaders,
      method: "POST",
      url: "/v1/works",
    });
    const work = createdWork.json<WorkResponse>();
    const bytes = Buffer.from("%PDF-1.7\ncontent");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const createdUpload = await app.inject({
      body: {
        clientSha256: sha256,
        contentType: "image/png",
        fileKind: "source",
        fileName: "disguised.png",
        sizeBytes: bytes.byteLength,
      },
      headers: workspaceHeaders,
      method: "POST",
      url: `/v1/works/${work.id}/uploads`,
    });
    const upload =
      createdUpload.json<CreateVaultUploadResponse>();

    await app.inject({
      headers: {
        "content-type": "application/octet-stream",
        ...workspaceHeaders,
      },
      method: "PUT",
      payload: bytes,
      url: upload.target.url,
    });
    const completed = await app.inject({
      headers: workspaceHeaders,
      method: "POST",
      url: `/v1/vault/uploads/${upload.file.id}/complete`,
    });

    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toMatchObject({
      detectedContentType: "application/pdf",
      failureCode: "file_signature_mismatch",
      status: "rejected",
    });
  });

  it("rejects client uploads for server-generated public files", async () => {
    const app = createServer();
    apps.push(app);
    const workspaceHeaders = {
      "x-workspace-id": "workspace-vault-public",
    };
    const createdWork = await app.inject({
      body: { title: "파생본 업로드 차단 작품" },
      headers: workspaceHeaders,
      method: "POST",
      url: "/v1/works",
    });
    const work = createdWork.json<WorkResponse>();
    const response = await app.inject({
      body: {
        clientSha256: "a".repeat(64),
        contentType: "image/webp",
        fileKind: "public",
        fileName: "public.webp",
        sizeBytes: 10,
      },
      headers: workspaceHeaders,
      method: "POST",
      url: `/v1/works/${work.id}/uploads`,
    });

    expect(response.statusCode).toBe(400);
  });
});
