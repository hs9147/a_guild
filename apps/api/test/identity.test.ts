import type {
  CreateWorkspaceEmailInvitationResponse,
  MonitoringAllowlistEntryResponse,
  WorkspaceEmailInvitationDeliveryResponse,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import { WorkspaceEmailInvitationProviderError } from "@artist-guild/domain";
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
      authenticatedAt: new Date().toISOString(),
      authenticationMethods: ["mfa"],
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
      body: { partyRef: "party-t1", name: "권리 보호 팀" },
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

  it("allows owner-approved Support access to read only until it is revoked", async () => {
    const context = createAppContext({ authenticator: new TestAuthenticator() });
    const app = createServer({ context });
    apps.push(app);
    const ownerHeaders = { authorization: "Bearer support-owner" };
    const created = await app.inject({
      body: { partyRef: "party-t2", name: "지원 접근" },
      headers: ownerHeaders,
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = created.json<WorkspaceResponse>();
    const grant = await app.inject({
      body: {
        expiresInSeconds: 600,
        reason: "장애 분석 지원",
        supportSubject: "support-operator",
      },
      headers: ownerHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/support-access-grants`,
    });
    const supportHeaders = {
      authorization: "Bearer support-operator",
      "x-workspace-id": workspace.id,
    };
    const read = await app.inject({
      headers: supportHeaders,
      method: "GET",
      url: "/v1/works",
    });
    const write = await app.inject({
      body: { description: "없어야 함", title: "변경 시도" },
      headers: supportHeaders,
      method: "POST",
      url: "/v1/works",
    });
    const revoked = await app.inject({
      headers: ownerHeaders,
      method: "DELETE",
      url: `/v1/workspaces/${workspace.id}/support-access-grants/${grant.json<{ id: string }>().id}`,
    });
    const afterRevoke = await app.inject({
      headers: supportHeaders,
      method: "GET",
      url: "/v1/works",
    });

    expect(grant.statusCode).toBe(201);
    expect(read.statusCode).toBe(200);
    expect(write.statusCode).toBe(403);
    expect(revoked.json()).toMatchObject({ status: "revoked" });
    expect(afterRevoke.statusCode).toBe(403);
  });

  it("records owner-approved retention policy revisions", async () => {
    const context = createAppContext({ authenticator: new TestAuthenticator() });
    const app = createServer({ context }); apps.push(app);
    const headers = { authorization: "Bearer retention-owner" };
    const workspace = (await app.inject({ body: { partyRef: "party-t3", name: "보존 정책" }, headers, method: "POST", url: "/v1/workspaces" })).json<WorkspaceResponse>();
    const approve = (version: string, activeLicenseRetentionDays: number) => app.inject({
      body: { activeLicenseRetentionDays, changeReason: `${version} 승인`, confirmation: workspace.id, evidencePackageRetentionDays: 3650, licenseDocumentRetentionDays: 2555, version },
      headers, method: "POST", url: `/v1/workspaces/${workspace.id}/retention-policies`,
    });
    const first = await approve("retention-v1", 2555);
    const second = await approve("retention-v2", 3650);
    const listed = await app.inject({ headers, method: "GET", url: `/v1/workspaces/${workspace.id}/retention-policies` });
    expect(first.json()).toMatchObject({ revision: 1, version: "retention-v1" });
    expect(second.json()).toMatchObject({ revision: 2, version: "retention-v2" });
    expect(listed.json()).toMatchObject({ items: [{ revision: 2 }, { revision: 1 }] });
  });

  it("delivers email invitations and records a failed retry history without storing the token", async () => {
    const sentInputs: Array<{ acceptUrl: string; idempotencyKey: string }> = [];
    let attempts = 0;
    const context = createAppContext({
      authenticator: new TestAuthenticator(),
      workspaceEmailInvitationAcceptanceBaseUrl:
        "https://app.example.test/invitations/accept",
      workspaceEmailInvitationProvider: {
        providerId: "identity-mail-test",
        send: async (input) => {
          attempts += 1;
          sentInputs.push({
            acceptUrl: input.acceptUrl,
            idempotencyKey: input.idempotencyKey,
          });
          if (attempts === 1) {
            throw new WorkspaceEmailInvitationProviderError(
              "temporary_rejection",
              "temporary rejection",
            );
          }
          return {
            providerMessageId: "identity-mail-message-2",
            sentAt: new Date().toISOString(),
          };
        },
      },
    });
    const app = createServer({ context });
    apps.push(app);
    const headers = { authorization: "Bearer invitation-owner" };
    const workspace = (
      await app.inject({
        body: { partyRef: "party-t4", name: "이메일 전달 원장" },
        headers,
        method: "POST",
        url: "/v1/workspaces",
      })
    ).json<WorkspaceResponse>();
    const createdResponse = await app.inject({
      body: { email: "invitee@example.test", role: "editor" },
      headers,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/email-invitations`,
    });
    const created =
      createdResponse.json<CreateWorkspaceEmailInvitationResponse>();
    const retried = await app.inject({
      body: { accessToken: created.accessToken },
      headers,
      method: "POST",
      url:
        `/v1/workspaces/${workspace.id}/email-invitations/` +
        `${created.invitation.id}/deliveries`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url:
        `/v1/workspaces/${workspace.id}/email-invitations/` +
        `${created.invitation.id}/deliveries`,
    });

    expect(createdResponse.statusCode).toBe(201);
    expect(created.delivery).toMatchObject({
      attemptNumber: 1,
      failureCode: "temporary_rejection",
      status: "failed",
    });
    expect(retried.statusCode).toBe(201);
    expect(retried.json<WorkspaceEmailInvitationDeliveryResponse>()).toMatchObject({
      attemptNumber: 2,
      providerMessageId: "identity-mail-message-2",
      status: "sent",
    });
    expect(listed.json()).toMatchObject({
      items: [{ attemptNumber: 1, status: "failed" }, { attemptNumber: 2, status: "sent" }],
      nextCursor: null,
    });
    expect(sentInputs).toHaveLength(2);
    expect(sentInputs[0]!.acceptUrl).toContain(created.accessToken);
    expect(sentInputs[0]!.idempotencyKey).not.toBe(
      sentInputs[1]!.idempotencyKey,
    );
    expect(JSON.stringify(listed.json())).not.toContain(created.accessToken);
  });
});
