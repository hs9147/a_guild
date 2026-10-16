import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import type { WorkResponse } from "@artist-guild/contracts";

const apps: ReturnType<typeof createServer>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });
const headers = { "x-workspace-id": "independent-media", "x-development-subject": "registrar" };

describe("independent media registry API", () => {
  it("creates, revises and reads music records without commission data and isolates workspaces", async () => {
    const app = createServer(); apps.push(app);
    const created = await app.inject({ method: "POST", url: "/v1/works", headers, payload: {
      title: "첫 싱글", medium: "music", contributors: [{ displayName: " 나래 ", role: "작곡·연주" }],
      authoredAt: "2026-01-01T00:00:00Z", firstPublishedAt: "2026-02-01T00:00:00Z",
      publicationUrls: ["https://music.example/first#listen"],
    } });
    expect(created.statusCode).toBe(201);
    const work = created.json<WorkResponse>();
    expect(work).toMatchObject({ medium: "music", contributors: [{ displayName: "나래", role: "작곡·연주" }], monitoringEnabled: false, createdBySubject: "registrar", publicationUrls: ["https://music.example/first"] });
    const updated = await app.inject({ method: "PATCH", url: `/v1/works/${work.id}`, headers, payload: {
      medium: "mixed", contributors: [...work.contributors, { displayName: "디자이너", role: "커버 디자인" }],
    } });
    expect(updated.statusCode).toBe(200);
    expect(updated.json<WorkResponse>().revisions).toMatchObject([
      { medium: "music", contributors: work.contributors },
      { medium: "mixed", contributors: [...work.contributors, { displayName: "디자이너", role: "커버 디자인" }] },
    ]);
    const unchanged = await app.inject({ method: "PATCH", url: `/v1/works/${work.id}`, headers, payload: { medium: "mixed" } });
    expect(unchanged.json().currentRevisionNumber).toBe(2);
    const fetched = await app.inject({ method: "GET", url: `/v1/works/${work.id}`, headers });
    expect(fetched.json().contributors).toHaveLength(2);
    const other = await app.inject({ method: "GET", url: `/v1/works/${work.id}`, headers: { ...headers, "x-workspace-id": "other" } });
    expect(other.statusCode).toBe(404);
    const cleared = await app.inject({ method: "PATCH", url: `/v1/works/${work.id}`, headers, payload: { contributors: [], publicationUrls: [], firstPublishedAt: null } });
    expect(cleared.json()).toMatchObject({ contributors: [], publicationUrls: [], currentRevisionNumber: 3 });
    expect(cleared.json().firstPublishedAt).toBeUndefined();
  });

  it.each([
    { medium: "audio" },
    { contributors: [{ displayName: " ", role: "작곡" }] },
    { contributors: [{ displayName: "나래", role: "작곡", ownershipShare: 100 }] },
    { contributors: Array.from({ length: 51 }, () => ({ displayName: "나래", role: "연주" })) },
    { publicationUrls: ["javascript:alert(1)"] },
  ])("rejects invalid user claims: %j", async (input) => {
    const app = createServer(); apps.push(app);
    const result = await app.inject({ method: "POST", url: "/v1/works", headers, payload: { title: "검증", ...input } });
    expect(result.statusCode).toBe(400);
  });

  it("retains explicit image-monitoring opt-in and existing independent licensing endpoints", async () => {
    const app = createServer(); apps.push(app);
    const response = await app.inject({ method: "POST", url: "/v1/works", headers, payload: { title: "커버", medium: "design", monitoring: { enabled: true, intervalMinutes: 1440 } } });
    expect(response.json().monitoringEnabled).toBe(true);
    const licenses = await app.inject({ method: "GET", url: "/v1/licenses", headers });
    expect(licenses.statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/v1/commissions", headers, payload: {} })).statusCode).toBe(404);
  });
});
