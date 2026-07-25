import type {
  DetectionResponse,
  RightsCaseResponse,
  WorkResponse,
} from "@artist-guild/contracts";
import { afterEach, describe, expect, it } from "vitest";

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
});
