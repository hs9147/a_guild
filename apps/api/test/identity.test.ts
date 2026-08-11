import type {
  MonitoringAllowlistEntryResponse,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { createAppContext } from "../src/app-context.js";
import {
  AuthenticationError,
  type RequestAuthenticator,
} from "../src/auth/oidc-authenticator.js";
import { createServer } from "../src/server.js";

const apps: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

class TestAuthenticator implements RequestAuthenticator {
  async authenticate(authorizationHeader: string | string[] | undefined) {
    if (
      typeof authorizationHeader !== "string" ||
      !authorizationHeader.startsWith("Bearer ")
    ) {
      throw new AuthenticationError("Bearer 액세스 토큰이 필요합니다.");
    }

    return {
      subject: authorizationHeader.slice("Bearer ".length),
    };
  }
}

describe("workspace identity API", () => {
  it("requires OIDC identity and applies workspace roles", async () => {
    const context = createAppContext({
      authenticator: new TestAuthenticator(),
    });
    const app = createServer({ context });
    apps.push(app);
    const ownerAuthorization = {
      authorization: "Bearer owner-subject",
    };
    const created = await app.inject({
      body: { name: "권리 보호 팀" },
      headers: ownerAuthorization,
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = created.json<WorkspaceResponse>();

    const addedViewer = await app.inject({
      body: { role: "viewer" },
      headers: ownerAuthorization,
      method: "PUT",
      url: `/v1/workspaces/${workspace.id}/memberships/viewer-subject`,
    });
    const viewerRead = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/works",
    });
    const ownerAllowlistWrite = await app.inject({
      body: { domain: "licensed.example" },
      headers: {
        ...ownerAuthorization,
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url: "/v1/monitoring/allowlist",
    });
    const viewerAllowlistRead = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/allowlist",
    });
    const viewerMonitoringRunsRead = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/runs",
    });
    const viewerMonitoringSummaryRead = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/runs/summary",
    });
    const viewerProviderCallsRead = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/provider-calls",
    });
    const viewerAllowlistWrite = await app.inject({
      body: { domain: "blocked.example" },
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url: "/v1/monitoring/allowlist",
    });
    const allowlistEntry =
      ownerAllowlistWrite.json<MonitoringAllowlistEntryResponse>();
    const viewerAllowlistUpdate = await app.inject({
      body: { includeSubdomains: true },
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "PATCH",
      url: `/v1/monitoring/allowlist/${allowlistEntry.id}`,
    });
    const viewerAllowlistReclassification = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url:
        `/v1/monitoring/allowlist/${allowlistEntry.id}` +
        "/reclassify",
    });
    const viewerBillingWrite = await app.inject({
      body: {
        amountMicros: "1000",
        billableUnits: 1,
        currency: "KRW",
        status: "billed",
      },
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "PUT",
      url: "/v1/monitoring/provider-calls/call-1/billing",
    });
    const viewerBillingFetchConfigurations = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/billing-fetch-configurations",
    });
    const viewerBillingFetchRuns = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/billing-fetch-runs",
    });
    const viewerBillingCorrection = await app.inject({
      body: {
        correctionReason: "정정 사유",
        status: "not_billed",
      },
      headers: {
        authorization: "Bearer viewer-subject",
        "idempotency-key": "viewer-correction-1",
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url:
        "/v1/monitoring/provider-calls/call-1/billing/corrections",
    });
    const viewerBillingHistory = await app.inject({
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/monitoring/provider-calls/missing/billing",
    });
    const ownerBillingWrite = await app.inject({
      body: {
        providerReference: "invoice-line-1",
        status: "not_billed",
      },
      headers: {
        ...ownerAuthorization,
        "x-workspace-id": workspace.id,
      },
      method: "PUT",
      url: "/v1/monitoring/provider-calls/missing/billing",
    });
    const viewerWrite = await app.inject({
      body: { title: "허용되지 않은 생성" },
      headers: {
        authorization: "Bearer viewer-subject",
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url: "/v1/works",
    });
    const outsiderRead = await app.inject({
      headers: {
        authorization: "Bearer outsider-subject",
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/works",
    });
    const unauthenticated = await app.inject({
      headers: { "x-workspace-id": workspace.id },
      method: "GET",
      url: "/v1/works",
    });

    expect(created.statusCode).toBe(201);
    expect(addedViewer.statusCode).toBe(200);
    expect(viewerRead.statusCode).toBe(200);
    expect(ownerAllowlistWrite.statusCode).toBe(201);
    expect(viewerAllowlistRead.statusCode).toBe(200);
    expect(viewerMonitoringRunsRead.statusCode).toBe(200);
    expect(viewerMonitoringSummaryRead.statusCode).toBe(200);
    expect(viewerProviderCallsRead.statusCode).toBe(200);
    expect(viewerAllowlistWrite.statusCode).toBe(403);
    expect(viewerAllowlistUpdate.statusCode).toBe(403);
    expect(viewerAllowlistReclassification.statusCode).toBe(403);
    expect(viewerBillingWrite.statusCode).toBe(403);
    expect(viewerBillingFetchConfigurations.statusCode).toBe(403);
    expect(viewerBillingFetchRuns.statusCode).toBe(403);
    expect(viewerBillingCorrection.statusCode).toBe(403);
    expect(viewerBillingHistory.statusCode).toBe(404);
    expect(ownerBillingWrite.statusCode).toBe(404);
    expect(viewerWrite.statusCode).toBe(403);
    expect(viewerWrite.json()).toMatchObject({
      code: "permission_denied",
    });
    expect(outsiderRead.statusCode).toBe(403);
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.headers["www-authenticate"]).toBe("Bearer");
  });
});
