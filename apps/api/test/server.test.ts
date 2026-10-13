import {
  createHash,
  createHmac,
  generateKeyPairSync,
  sign as signPayload,
} from "node:crypto";

import type {
  CaseCaptureResponse,
  CaseResponseResponse,
  CaseResponseDeliveryResponse,
  CaseResponseInboundResponse,
  CaseResponseInboundWebhookResponse,
  CreateSubjectActivityDisclosureResponse,
  CreateLicenseAcceptanceSessionResponse,
  CreateCaseEvidenceAttachmentResponse,
  CreateCaseEvidenceAttachmentDownloadResponse,
  CreateCaseCaptureDownloadResponse,
  CreateCaseCaptureArtifactDownloadResponse,
  CreateVaultUploadResponse,
  DetectionResponse,
  EvidenceManifest,
  EvidencePackageResponse,
  LicenseDocumentResponse,
  LicenseResponse,
  LicenseSignatureEnvelopeResponse,
  LicenseTemplateResponse,
  ListLicenseAcceptanceSessionsResponse,
  MonitoringAllowlistEntryResponse,
  MonitoringRunResponse,
  NotificationResponse,
  PublicLicenseAcceptanceViewResponse,
  ReclassifyMonitoringAllowlistEntryResponse,
  RightsCaseResponse,
  SubjectActivityDisclosureResponse,
  WorkResponse,
  WorkspaceDeletionRequestResponse,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import {
  InMemoryMonitoringRunQueryRepository,
  InMemoryCaseCaptureRepository,
  InMemoryAuditExportRepository,
  InMemoryEventOperationsRepository,
  InMemoryWorkspaceDataExportRepository,
  InMemoryMonitoringProviderBillingRepository,
  InMemoryMonitoringProviderCallRepository,
  InMemoryNotificationRepository,
  InMemoryCryptographicOperations,
  InMemoryVaultObjectStore,
  HmacLicenseSignatureWebhookVerifier,
  HmacSubscriptionWebhookVerifier,
  StripeSubscriptionWebhookVerifier,
  HmacCaseResponseDeliveryWebhookVerifier,
  AwsKmsEd25519EvidenceManifestIntegrity,
  canonicalCaseResponseDeliveryWebhookJson,
  canonicalLicenseSignatureWebhookJson,
  canonicalSubscriptionWebhookJson,
} from "@artist-guild/infrastructure";
import {
  Notification,
  type LicenseSignatureWebhookVerifier,
  type VerifyLicenseSignatureWebhookInput,
} from "@artist-guild/domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createAppContext,
  type AppContext,
} from "../src/app-context.js";
import { createServer } from "../src/server.js";

const apps: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("API server", () => {
  it("publishes KMS Ed25519 verification keys and verifies manifests without workspace authentication", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const integrity =
      await AwsKmsEd25519EvidenceManifestIntegrity.create("test-kms-key", {
        keyId: "api-public-kms-ed25519-v1",
        operations: {
          async getPublicKey() {
            return {
              keySpec: "ECC_NIST_EDWARDS25519",
              keyUsage: "SIGN_VERIFY",
              publicKey: publicKey.export({ format: "der", type: "spki" }),
              signingAlgorithms: ["ED25519_SHA_512"],
            };
          },
          async sign(_keyId, message) {
            return {
              signature: signPayload(null, message, privateKey),
              signingAlgorithm: "ED25519_SHA_512",
            };
          },
        },
      });
    const context = createAppContext({ evidenceIntegrity: integrity });
    const app = createServer({ context });
    apps.push(app);
    const manifest = {
      generatedAt: "2026-08-24T00:00:00.000Z",
      generatedBySubject: "public-verification-test",
      packageId: "public-verification-package",
      schemaVersion: 1,
      workspaceId: "public-verification-workspace",
    } as unknown as EvidenceManifest;
    const sealed = await integrity.seal(manifest);

    const key = await app.inject({
      method: "GET",
      url: `/v1/evidence-manifest-verification-keys/${sealed.keyId}`,
    });
    const verified = await app.inject({
      body: { integrity: sealed, manifest },
      method: "POST",
      url: "/v1/evidence-manifests/verify",
    });
    const tampered = await app.inject({
      body: {
        integrity: sealed,
        manifest: { ...manifest, packageId: "tampered" },
      },
      method: "POST",
      url: "/v1/evidence-manifests/verify",
    });
    const missingKey = await app.inject({
      method: "GET",
      url: "/v1/evidence-manifest-verification-keys/missing",
    });

    expect(key.statusCode).toBe(200);
    expect(key.headers["cache-control"]).toBe(
      "public, max-age=3600, immutable",
    );
    expect(key.json()).toMatchObject({
      algorithm: "ed25519-sha256",
      keyId: sealed.keyId,
      publicKeyJwk: { crv: "Ed25519", kty: "OKP" },
    });
    expect(verified.json()).toEqual({
      algorithm: "ed25519-sha256",
      keyId: sealed.keyId,
      manifestSha256: sealed.manifestSha256,
      valid: true,
      verificationMode: "public_key",
    });
    expect(tampered.json()).toMatchObject({ valid: false });
    expect(missingKey.statusCode).toBe(404);
  });

  it("reports Free subscription usage and enforces its work limit", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "free-owner",
      "x-workspace-id": "free-workspace",
    };
    const responses = [];
    for (let index = 1; index <= 4; index += 1) {
      responses.push(
        await app.inject({
          body: { title: `Free 작품 ${index}` },
          headers,
          method: "POST",
          url: "/v1/works",
        }),
      );
    }
    const subscription = await app.inject({
      headers,
      method: "GET",
      url: "/v1/subscription",
    });

    expect(responses.map((response) => response.statusCode)).toEqual([
      201, 201, 201, 409,
    ]);
    expect(subscription.json()).toMatchObject({
      limits: { maxWorks: 3, minimumMonitoringIntervalMinutes: 1440 },
      plan: "free",
      status: "active",
      usage: { workCount: 3 },
    });
  });

  it("authenticates and idempotently applies subscription webhooks", async () => {
    const provider = "billing-test";
    const secret = "subscription-webhook-secret-at-least-32-bytes";
    const context = createAppContext({
      subscriptionWebhookVerifier: new HmacSubscriptionWebhookVerifier(
        provider,
        secret,
      ),
    });
    const app = createServer({ context });
    apps.push(app);
    const body = {
      eventId: "billing-event-1",
      limits: {
        maxMonthlyMonitoringRuns: 500,
        maxStorageBytes: 10_737_418_240,
        maxWorks: 50,
        minimumMonitoringIntervalMinutes: 60,
      },
      occurredAt: new Date().toISOString(),
      plan: "pro",
      providerCustomerId: "customer-api-1",
      providerSubscriptionId: "subscription-api-1",
      status: "active",
      workspaceId: "paid-workspace",
    };
    const timestamp = String(Math.floor(Date.now() / 1_000));
    const signature = createHmac("sha256", secret)
      .update(`${timestamp}.${canonicalSubscriptionWebhookJson(body)}`)
      .digest("hex");
    const request = {
      body,
      headers: {
        "x-subscription-signature-sha256": `sha256=${signature}`,
        "x-subscription-signature-timestamp": timestamp,
      },
      method: "POST" as const,
      url: `/v1/webhooks/subscriptions/${provider}`,
    };

    const applied = await app.inject(request);
    const duplicate = await app.inject(request);
    const rejected = await app.inject({
      ...request,
      headers: {
        ...request.headers,
        "x-subscription-signature-sha256": `sha256=${"0".repeat(64)}`,
      },
    });
    const revisions = await app.inject({
      headers: {
        "x-development-subject": "billing-owner",
        "x-workspace-id": "paid-workspace",
      },
      method: "GET",
      url: "/v1/subscription/revisions",
    });

    expect(applied.statusCode).toBe(200);
    expect(applied.json()).toMatchObject({
      outcome: "applied",
      subscription: {
        currentRevisionNumber: 2,
        plan: "pro",
        provider,
      },
    });
    expect(duplicate.json()).toMatchObject({ outcome: "duplicate" });
    expect(rejected.statusCode).toBe(403);
    expect(revisions.json()).toMatchObject({
      items: [
        { revisionNumber: 1, source: "free_default" },
        {
          providerEventId: "billing-event-1",
          revisionNumber: 2,
          source: "provider_webhook",
        },
      ],
    });
  });

  it("verifies Stripe raw webhook bytes and maps signed subscription events", async () => {
    const now = new Date();
    const timestamp = Math.floor(now.getTime() / 1_000);
    const secret = "whsec_api_route_test_secret_123456789";
    const verifier = new StripeSubscriptionWebhookVerifier(
      "stripe",
      secret,
      {
        price_api_creator: {
          limits: {
            maxMonthlyMonitoringRuns: 500,
            maxStorageBytes: 10_737_418_240,
            maxWorks: 50,
            minimumMonitoringIntervalMinutes: 60,
          },
          plan: "creator",
        },
      },
      { clock: { now: () => now }, expectedLivemode: false },
    );
    const context = createAppContext({ subscriptionWebhookVerifier: verifier });
    const app = createServer({ context });
    apps.push(app);
    const event = {
      created: timestamp,
      data: {
        object: {
          customer: "cus_api_stripe",
          id: "sub_api_stripe",
          items: {
            data: [{ price: { id: "price_api_creator" } }],
          },
          metadata: { artist_guild_workspace_id: "stripe-workspace-api" },
          object: "subscription",
          status: "active",
        },
      },
      id: "evt_api_stripe_1",
      livemode: false,
      object: "event",
      type: "customer.subscription.updated",
    };
    const rawBody = ` {\n${JSON.stringify(event).slice(1)}`;
    const signature = createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
    const request = {
      body: rawBody,
      headers: {
        "content-type": "application/json",
        "stripe-signature": `t=${timestamp},v1=${signature}`,
      },
      method: "POST" as const,
      url: "/v1/webhooks/subscriptions/stripe",
    };
    const applied = await app.inject(request);
    const duplicate = await app.inject(request);
    const rejected = await app.inject({
      ...request,
      body: `${rawBody} `,
    });

    expect(applied.statusCode).toBe(200);
    expect(applied.json()).toMatchObject({
      outcome: "applied",
      subscription: {
        plan: "creator",
        provider: "stripe",
        providerCustomerId: "cus_api_stripe",
        status: "active",
      },
    });
    expect(duplicate.json()).toMatchObject({ outcome: "duplicate" });
    expect(rejected.statusCode).toBe(403);
  });

  it("reports health", async () => {
    const app = createServer();
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/health",
    });
    const capabilities = await app.inject({
      method: "GET",
      url: "/v1/system/capabilities",
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      service: "artist-guild-api",
      status: "ok",
    });
    expect(capabilities.json()).toMatchObject({
      capabilities: expect.arrayContaining([
        expect.objectContaining({
          id: "subject-activity-disclosure",
          status: "implemented",
        }),
      ]),
      directoryProfileBoundary: {
        directoryIndexFields: ["name", "orgRef", "profileRef"],
        profileBodyOwner: "artist-guild",
        profileReferenceMode: "opaque-reference",
      },
    });
  });

  it("requires recent step-up authentication for owner transfer and member deletion", async () => {
    const app = createServer();
    apps.push(app);
    const owner = "identity-owner";
    const nextOwner = "identity-next-owner";
    const workspaceResponse = await app.inject({
      body: { partyRef: "party-t5", name: "멤버 수명주기" },
      headers: { "x-development-subject": owner },
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = workspaceResponse.json<WorkspaceResponse>();
    const invited = await app.inject({
      body: { role: "editor", subject: nextOwner },
      headers: { "x-development-subject": owner },
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/membership-invitations`,
    });
    const missingStepUp = await app.inject({
      body: { confirmation: workspace.id, newOwnerSubject: nextOwner },
      headers: { "x-development-subject": owner },
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/owner-transfer`,
    });
    const stepUpHeaders = {
      "x-development-authenticated-at": new Date().toISOString(),
      "x-development-authentication-methods": "pwd,mfa",
      "x-development-subject": owner,
    };
    const assurance = await app.inject({
      headers: stepUpHeaders,
      method: "GET",
      url: "/v1/auth/session",
    });
    const transferred = await app.inject({
      body: { confirmation: workspace.id, newOwnerSubject: nextOwner },
      headers: stepUpHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/owner-transfer`,
    });
    const deleted = await app.inject({
      headers: {
        ...stepUpHeaders,
        "x-development-subject": nextOwner,
      },
      method: "DELETE",
      url: `/v1/workspaces/${workspace.id}/memberships/${owner}`,
    });
    const memberships = await app.inject({
      headers: { "x-development-subject": nextOwner },
      method: "GET",
      url: `/v1/workspaces/${workspace.id}/memberships`,
    });

    expect(invited.statusCode).toBe(201);
    expect(missingStepUp.statusCode).toBe(403);
    expect(missingStepUp.json()).toMatchObject({
      code: "step_up_authentication_required",
    });
    expect(assurance.json()).toMatchObject({
      authenticationMethods: ["pwd", "mfa"],
      stepUpValidUntil: expect.any(String),
      subject: owner,
    });
    expect(transferred.json()).toMatchObject({
      newOwner: { role: "owner", subject: nextOwner },
      previousOwner: { role: "admin", subject: owner },
    });
    expect(deleted.statusCode).toBe(204);
    expect(memberships.json()).toMatchObject({
      items: [{ role: "owner", subject: nextOwner }],
    });
  });

  it("issues hashed email invitation tokens and accepts them once for the authenticated email", async () => {
    const app = createServer();
    apps.push(app);
    const ownerHeaders = {
      "x-development-email": "owner@example.test",
      "x-development-subject": "email-owner",
    };
    const createdWorkspace = await app.inject({
      body: { partyRef: "party-t6", name: "이메일 초대" },
      headers: ownerHeaders,
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = createdWorkspace.json<WorkspaceResponse>();
    const invitationResponse = await app.inject({
      body: { email: "invitee@example.test", role: "editor" },
      headers: ownerHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/email-invitations`,
    });
    const invitation = invitationResponse.json<{
      accessToken: string;
      invitation: { id: string; status: string };
    }>();
    const listed = await app.inject({
      headers: ownerHeaders,
      method: "GET",
      url: `/v1/workspaces/${workspace.id}/email-invitations`,
    });
    const wrongEmail = await app.inject({
      body: { accessToken: invitation.accessToken },
      headers: {
        "x-development-email": "other@example.test",
        "x-development-subject": "wrong-invitee",
      },
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/email-invitations/${invitation.invitation.id}/accept`,
    });
    const accepted = await app.inject({
      body: { accessToken: invitation.accessToken },
      headers: {
        "x-development-email": "invitee@example.test",
        "x-development-subject": "email-invitee",
      },
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/email-invitations/${invitation.invitation.id}/accept`,
    });
    const acceptedAgain = await app.inject({
      body: { accessToken: invitation.accessToken },
      headers: {
        "x-development-email": "invitee@example.test",
        "x-development-subject": "email-invitee",
      },
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/email-invitations/${invitation.invitation.id}/accept`,
    });

    expect(invitationResponse.statusCode).toBe(201);
    expect(invitationResponse.headers["cache-control"]).toBe("no-store");
    expect(invitation.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(listed.json()).toMatchObject({
      items: [{ email: "invitee@example.test", id: invitation.invitation.id, status: "pending" }],
    });
    expect(JSON.stringify(listed.json())).not.toContain(invitation.accessToken);
    expect(wrongEmail.statusCode).toBe(400);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ role: "editor", subject: "email-invitee" });
    expect(acceptedAgain.statusCode).toBe(200);
  });

  it("reports permission-scoped event backlog and alert status", async () => {
    const context = createAppContext({
      eventOperationsRepository: new InMemoryEventOperationsRepository({
        inbox: { completed: 3, failed: 1, maximumAttempts: 2, processing: 2 },
        outbox: { failed: 0, maximumAttempts: 1, pending: 4, publishedRetained: 8 },
      }),
    });
    const app = createServer({ context }); apps.push(app);
    const subject = "event-operations-owner";
    const created = await app.inject({ body: { partyRef: "party-t7", name: "이벤트 운영" }, headers: { "x-development-subject": subject }, method: "POST", url: "/v1/workspaces" });
    const workspace = created.json<WorkspaceResponse>();
    const response = await app.inject({ headers: { "x-development-subject": subject, "x-workspace-id": workspace.id }, method: "GET", url: "/v1/operations/events/status" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({ alerts: { status: "warning" }, inbox: { failed: 1, processing: 2 }, outbox: { pending: 4 } });
  });

  it("reports permission-scoped KMS and TSA health without sensitive failure details", async () => {
    const operations = new InMemoryCryptographicOperations({
      configured: { kms: true, tsa: true },
    });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      operations.record({
        at: new Date(Date.now() + attempt).toISOString(),
        durationMs: 10 + attempt,
        failureCode:
          attempt === 0
            ? "arn:aws:kms:secret-value"
            : "AccessDeniedException",
        operation: "kms_sign",
        outcome: "failed",
        service: "kms",
      });
    }
    const context = createAppContext({
      cryptographicOperations: operations,
    });
    const app = createServer({ context });
    apps.push(app);
    const subject = "cryptographic-operations-owner";
    const workspace = (
      await app.inject({
        body: { partyRef: "party-t8", name: "암호 서비스 운영" },
        headers: { "x-development-subject": subject },
        method: "POST",
        url: "/v1/workspaces",
      })
    ).json<WorkspaceResponse>();
    const response = await app.inject({
      headers: {
        "x-development-subject": subject,
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/operations/cryptography/status",
    });
    const metrics = await app.inject({
      headers: {
        "x-development-subject": subject,
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/operations/cryptography/metrics",
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({
      alerts: {
        reasons: ["kms_consecutive_failures"],
        status: "critical",
      },
      services: {
        kms: {
          configured: true,
          counts: { attempted: 3, failed: 3, succeeded: 0 },
        },
        tsa: { configured: true },
      },
    });
    expect(response.body).not.toContain("arn:aws");
    expect(response.body).not.toContain("secret-value");
    expect(metrics.statusCode).toBe(200);
    expect(metrics.headers["cache-control"]).toBe("no-store");
    expect(metrics.headers["content-type"]).toContain("text/plain");
    expect(metrics.body).toContain(
      'artist_guild_cryptographic_operations_total{outcome="failed",service="kms"} 3',
    );
    expect(metrics.body).toContain(
      'artist_guild_cryptographic_operation_duration_seconds_sum{service="kms"} 0.033',
    );
    expect(metrics.body).toContain(
      'artist_guild_cryptographic_alert_status{severity="critical"} 1',
    );
    expect(metrics.body).not.toContain("arn:aws");
    expect(metrics.body).not.toContain("secret-value");
  });

  it("reports permission-scoped case-capture processing status", async () => {
    const captures = new InMemoryCaseCaptureRepository();
    await captures.recordCleanupRun({
      completedAt: "2026-08-20T00:05:00.000Z",
      cutoffAt: "2026-08-19T00:00:00.000Z",
      deletedCount: 0,
      errorCode: "case_capture_orphan_cleanup_failed",
      errorMessage: "sanitized cleanup failure",
      id: "cleanup-failed-api",
      referencedCount: 0,
      scannedCount: 1,
      skippedCount: 1,
      startedAt: "2026-08-20T00:00:00.000Z",
      status: "failed",
    });
    vi.spyOn(captures, "metrics").mockResolvedValue({
      capturedRecent: 5,
      failedRecent: 1,
      requested: 2,
    });
    const context = createAppContext({ caseCaptureRepository: captures });
    const app = createServer({ context }); apps.push(app);
    const subject = "capture-operations-owner";
    const created = await app.inject({
      body: { partyRef: "party-t9", name: "캡처 운영" },
      headers: { "x-development-subject": subject },
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = created.json<WorkspaceResponse>();
    const response = await app.inject({
      headers: {
        "x-development-subject": subject,
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/operations/captures/status",
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({
      alerts: {
        reasons: [
          "case_capture_cleanup_failed",
          "case_capture_recent_failures",
        ],
        status: "critical",
      },
      cleanup: {
        latest: {
          errorCode: "case_capture_orphan_cleanup_failed",
          status: "failed",
        },
      },
      counts: { capturedRecent: 5, failedRecent: 1, requested: 2 },
      delays: { oldestRequestedMs: 0 },
    });
  });

  it("exports permission-scoped audit events as integrity-addressed NDJSON", async () => {
    const events: ConstructorParameters<typeof InMemoryAuditExportRepository>[0] = [];
    const auditExports = new InMemoryAuditExportRepository(events);
    const context = createAppContext({ auditExportRepository: auditExports });
    const app = createServer({ context });
    apps.push(app);
    const subject = "audit-owner";
    const workspaceResponse = await app.inject({
      body: { partyRef: "party-t10", name: "감사 내보내기 작업공간" },
      headers: { "x-development-subject": subject },
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = workspaceResponse.json<WorkspaceResponse>();
    events.push({
      aggregateId: "work-audit-1",
      aggregateType: "work",
      id: "event-audit-1",
      occurredAt: "2026-08-12T01:00:00.000Z",
      payload: { title: "감사 대상", nested: { z: 2, a: 1 } },
      type: "work.created",
      version: 1,
      workspaceId: workspace.id,
    });

    const response = await app.inject({
      headers: {
        "x-development-subject": subject,
        "x-workspace-id": workspace.id,
      },
      method: "GET",
      url: "/v1/audit-events/export.ndjson?from=2026-08-12T00%3A00%3A00.000Z&to=2026-08-13T00%3A00%3A00.000Z",
    });
    const lines = response.body.trimEnd().split("\n").map((line) => JSON.parse(line));
    const digest = createHash("sha256").update(response.rawPayload).digest("hex");

    expect(workspaceResponse.statusCode).toBe(201);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["content-type"]).toContain("application/x-ndjson");
    expect(response.headers["content-disposition"]).toContain("attachment;");
    expect(response.headers["x-content-sha256"]).toBe(digest);
    expect(response.headers["x-audit-export-id"]).toBeTruthy();
    expect(lines).toEqual([
      expect.objectContaining({
        eventCount: 1,
        format: "artist-guild-audit-ndjson-v1",
        kind: "manifest",
        workspaceId: workspace.id,
      }),
      expect.objectContaining({
        id: "event-audit-1",
        kind: "event",
        payload: { nested: { a: 1, z: 2 }, title: "감사 대상" },
        payloadSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      }),
    ]);
    expect(auditExports.exports).toHaveLength(1);
    expect(auditExports.exports[0]?.requestedBySubjectHash).toBe(
      createHash("sha256").update(subject).digest("hex"),
    );
  });

  it("exports permission-scoped workspace data with integrity headers", async () => {
    const repository = new InMemoryWorkspaceDataExportRepository([
      { section: "works", data: { id: "work-portable-1", title: "이동 가능한 작품" } },
      { section: "vault_files", data: { id: "vault-portable-1", sha256: "a".repeat(64) } },
    ]);
    const context = createAppContext({ workspaceDataExportRepository: repository });
    const app = createServer({ context });
    apps.push(app);
    const subject = "data-export-owner";
    const created = await app.inject({ body: { partyRef: "party-t11", name: "데이터 이동 작업공간" }, headers: { "x-development-subject": subject }, method: "POST", url: "/v1/workspaces" });
    const workspace = created.json<WorkspaceResponse>();
    const response = await app.inject({ headers: { "x-development-subject": subject, "x-workspace-id": workspace.id }, method: "GET", url: "/v1/exports/workspace-data.ndjson" });
    const digest = createHash("sha256").update(response.rawPayload).digest("hex");
    const lines = response.body.trimEnd().split("\n").map((line) => JSON.parse(line));
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.headers["x-content-sha256"]).toBe(digest);
    expect(response.headers["x-data-export-id"]).toBeTruthy();
    expect(lines[0]).toMatchObject({ format: "artist-guild-workspace-data-ndjson-v1", recordCount: 2 });
    expect(repository.exports).toHaveLength(1);
  });

  it("creates an external signature envelope and accepts a signed completion webhook", async () => {
    const providerId = "signature-provider-test";
    const webhookSecret = "test-license-signature-webhook-secret-123456";
    const completedDocument = new TextEncoder().encode(
      "%PDF-1.7\ncompleted signature document",
    );
    const context = createAppContext({
      licensePdfRenderer: {
        rendererVersion: "api-signature-json-v1",
        async render(input) {
          return new TextEncoder().encode(JSON.stringify(input));
        },
      },
      licenseSignatureProvider: {
        providerId,
        async createEnvelope(input) {
          expect(input.documentSha256).toBe(
            createHash("sha256").update(input.documentBytes).digest("hex"),
          );
          expect(input.idempotencyKey).toBe(input.clientEnvelopeId);
          return {
            providerEnvelopeId: "provider-envelope-api-1",
            status: "sent" as const,
          };
        },
        async fetchCompletionArtifacts() {
          return {
            certificate: {
              bytes: new TextEncoder().encode('{"certificate":"api-1"}'),
              contentType: "application/json",
            },
            completedDocument: {
              bytes: completedDocument,
              contentType: "application/pdf",
            },
          };
        },
      },
      licenseSignatureWebhookVerifier:
        new HmacLicenseSignatureWebhookVerifier(
          providerId,
          webhookSecret,
        ),
    });
    const app = createServer({ context });
    apps.push(app);
    const headers = {
      "x-development-subject": "signature-owner",
      "x-workspace-id": "workspace-signature-api",
    };
    const work = (
      await app.inject({
        body: { title: "전자서명 API 작품" },
        headers,
        method: "POST",
        url: "/v1/works",
      })
    ).json<WorkResponse>();
    const license = (
      await app.inject({
        body: {
          buyerEmail: "signer@example.com",
          buyerName: "서명 구매자",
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
        },
        headers,
        method: "POST",
        url: "/v1/licenses",
      })
    ).json<LicenseResponse>();
    await app.inject({
      body: { status: "issued" },
      headers,
      method: "PATCH",
      url: `/v1/licenses/${license.id}/status`,
    });
    const created = await app.inject({
      headers,
      method: "POST",
      url: `/v1/licenses/${license.id}/signature-envelopes`,
    });
    const envelope = created.json<LicenseSignatureEnvelopeResponse>();
    const completedDocumentSha256 = createHash("sha256")
      .update(completedDocument)
      .digest("hex");
    const webhookBody = {
      completionProofId: "proof-api-1",
      envelopeId: envelope.id,
      eventId: "provider-event-api-1",
      occurredAt: new Date().toISOString(),
      providerEnvelopeId: envelope.providerEnvelopeId,
      signerEmail: "signer@example.com",
      signerName: "서명 구매자",
      status: "completed" as const,
      workspaceId: "workspace-signature-api",
    };
    const timestamp = String(Math.floor(Date.now() / 1_000));
    const signature = createHmac("sha256", webhookSecret)
      .update(
        `${timestamp}.${canonicalLicenseSignatureWebhookJson(webhookBody)}`,
      )
      .digest("hex");
    const completed = await app.inject({
      body: webhookBody,
      headers: {
        "x-license-signature-sha256": `sha256=${signature}`,
        "x-license-signature-timestamp": timestamp,
      },
      method: "POST",
      url: `/v1/webhooks/license-signatures/${providerId}`,
    });
    const completedArtifact = await app.inject({
      headers,
      method: "GET",
      url: `/v1/license-signature-envelopes/${envelope.id}/artifacts/completed_document`,
    });
    const certificateArtifact = await app.inject({
      headers,
      method: "GET",
      url: `/v1/license-signature-envelopes/${envelope.id}/artifacts/completion_certificate`,
    });
    const sourceArtifact = await app.inject({
      headers,
      method: "GET",
      url: `/v1/license-signature-envelopes/${envelope.id}/artifacts/source_document`,
    });
    const duplicate = await app.inject({
      body: webhookBody,
      headers: {
        "x-license-signature-sha256": `sha256=${signature}`,
        "x-license-signature-timestamp": timestamp,
      },
      method: "POST",
      url: `/v1/webhooks/license-signatures/${providerId}`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${license.id}/signature-envelopes`,
    });
    const accepted = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${license.id}`,
    });
    const unsigned = await app.inject({
      body: { ...webhookBody, eventId: "provider-event-api-2" },
      method: "POST",
      url: `/v1/webhooks/license-signatures/${providerId}`,
    });

    expect(created.statusCode).toBe(201);
    expect(envelope).toMatchObject({
      licenseDocumentId: expect.any(String),
      licenseId: license.id,
      provider: providerId,
      status: "sent",
    });
    expect(completed.statusCode).toBe(200);
    expect(completedArtifact.statusCode).toBe(200);
    expect(completedArtifact.rawPayload).toEqual(Buffer.from(completedDocument));
    expect(completedArtifact.headers["x-content-sha256"]).toBe(
      completedDocumentSha256,
    );
    expect(certificateArtifact.statusCode).toBe(200);
    expect(certificateArtifact.body).toBe('{"certificate":"api-1"}');
    expect(sourceArtifact.statusCode).toBe(200);
    expect(sourceArtifact.headers["content-type"]).toContain("application/pdf");
    expect(sourceArtifact.headers["cache-control"]).toBe("private, no-store");
    expect(completed.json()).toEqual({
      duplicate: false,
      envelopeId: envelope.id,
      status: "completed",
    });
    expect(duplicate.json()).toEqual({
      duplicate: true,
      envelopeId: envelope.id,
      status: "completed",
    });
    expect(listed.json()).toMatchObject({
      items: [
        {
          completedDocumentSha256,
          completedDocumentArchivedAt: expect.any(String),
          completionCertificateSha256: expect.any(String),
          sourceDocumentSha256: expect.any(String),
          completionProofId: "proof-api-1",
          id: envelope.id,
          status: "completed",
        },
      ],
      nextCursor: null,
    });
    expect(accepted.json()).toMatchObject({ status: "accepted" });
    expect(unsigned.statusCode).toBe(403);
  });

  it("preserves the exact signature webhook body and forwards DocuSign HMAC headers", async () => {
    let received: VerifyLicenseSignatureWebhookInput | undefined;
    const verifier: LicenseSignatureWebhookVerifier = {
      async verify(input) {
        received = input;
        return {
          normalizedPayload: {
            envelopeId: "missing-envelope",
            eventId: "docusign:event-1",
            occurredAt: "2026-08-24T03:00:00.000Z",
            providerEnvelopeId: "provider-envelope-1",
            status: "sent",
            workspaceId: "workspace-1",
          },
          payloadSha256: createHash("sha256")
            .update(input.rawPayload!)
            .digest("hex"),
        };
      },
    };
    const app = createServer({
      context: createAppContext({
        licenseSignatureProvider: {
          providerId: "docusign",
          async createEnvelope() {
            throw new Error("not used");
          },
          async fetchCompletionArtifacts() {
            throw new Error("not used");
          },
        },
        licenseSignatureWebhookVerifier: verifier,
      }),
    });
    apps.push(app);
    const rawBody = '{\n  "event": "envelope-sent",\n  "retryCount": 0\n}';
    const response = await app.inject({
      body: rawBody,
      headers: {
        "content-type": "application/json",
        "x-authorization-digest": "HMACSHA256",
        "x-docusign-signature-1": "signature-one",
        "x-docusign-signature-2": "signature-two",
      },
      method: "POST",
      url: "/v1/webhooks/license-signatures/docusign",
    });

    expect(response.statusCode).toBe(404);
    expect(received).toMatchObject({
      algorithm: "HMACSHA256",
      provider: "docusign",
      signature: "signature-one,signature-two",
    });
    expect(Buffer.from(received!.rawPayload!)).toEqual(Buffer.from(rawBody));
  });

  it("manages personal notification preferences and in-app read state", async () => {
    const repository = new InMemoryNotificationRepository();
    let sequence = 0;
    const notification = Notification.createLicenseExpiration(
      {
        buyerName: "API 구매자",
        licenseId: "license-notification-api",
        licenseRevisionNumber: 1,
        preference: {
          licenseExpiryEmail: false,
          licenseExpiryInApp: true,
          licenseExpiryLeadDays: 14,
          subject: "artist-notification",
          workspaceId: "workspace-notification",
        },
        recipientSubject: "artist-notification",
        validUntil: "2026-09-01T00:00:00.000Z",
        workTitle: "API 알림 작품",
        workspaceId: "workspace-notification",
      },
      {
        clock: { now: () => new Date("2026-08-08T00:00:00.000Z") },
        ids: { next: () => `api-notification-${++sequence}` },
      },
    );
    await repository.create(notification);
    const app = createServer({
      context: createAppContext({ notificationRepository: repository }),
    });
    apps.push(app);
    const headers = {
      "x-development-subject": "artist-notification",
      "x-workspace-id": "workspace-notification",
    };

    const defaults = await app.inject({
      headers,
      method: "GET",
      url: "/v1/notification-preferences/me",
    });
    const updated = await app.inject({
      body: {
        email: "artist@example.com",
        licenseExpiryEmail: true,
        licenseExpiryLeadDays: 30,
      },
      headers,
      method: "PUT",
      url: "/v1/notification-preferences/me",
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: "/v1/notifications?limit=20",
    });
    const listedNotification = listed.json<{
      items: NotificationResponse[];
    }>().items[0]!;
    const read = await app.inject({
      headers,
      method: "POST",
      url: `/v1/notifications/${listedNotification.id}/read`,
    });
    const hidden = await app.inject({
      headers: {
        ...headers,
        "x-development-subject": "another-artist",
      },
      method: "GET",
      url: "/v1/notifications",
    });

    expect(defaults.statusCode).toBe(200);
    expect(defaults.json()).toMatchObject({
      licenseExpiryEmail: false,
      licenseExpiryInApp: true,
      licenseExpiryLeadDays: 14,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      email: "artist@example.com",
      licenseExpiryEmail: true,
      licenseExpiryLeadDays: 30,
    });
    expect(listed.statusCode).toBe(200);
    expect(listedNotification).toMatchObject({
      licenseId: "license-notification-api",
      recipientSubject: "artist-notification",
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toHaveProperty("readAt");
    expect(hidden.json()).toEqual({ items: [], nextCursor: null });
  });

  it("creates and lists works inside a workspace", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "artist-provenance",
      "x-workspace-id": "workspace-a",
    };

    const created = await app.inject({
      body: {
        aiDisclosure: {
          classification: "human",
          tools: [],
        },
        authoredAt: "2026-07-01T00:00:00.000Z",
        description: "첫 작품",
        firstPublishedAt: "2026-07-10T00:00:00.000Z",
        publicationUrls: ["https://portfolio.example/spring#hero"],
        title: "봄의 초상",
      },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const work = created.json<WorkResponse>();
    const revised = await app.inject({
      body: {
        aiDisclosure: {
          classification: "ai_assisted",
          processNote: "색상 조합 검토",
          tools: ["Tool API"],
        },
        publicationUrls: [
          "https://portfolio.example/spring",
          "https://social.example/posts/1",
        ],
        title: "봄의 초상 공개본",
      },
      headers: {
        ...headers,
        "x-development-subject": "artist-editor",
      },
      method: "PATCH",
      url: `/v1/works/${work.id}`,
    });
    const fetched = await app.inject({
      headers,
      method: "GET",
      url: `/v1/works/${work.id}`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: "/v1/works",
    });
    const monitoringConfigured = await app.inject({
      body: { enabled: false, intervalMinutes: 360 },
      headers: {
        ...headers,
        "x-development-subject": "monitoring-editor",
      },
      method: "PATCH",
      url: `/v1/works/${work.id}/monitoring`,
    });

    expect(created.statusCode).toBe(201);
    expect(work).toMatchObject({
      aiDisclosure: {
        classification: "human",
        declaredBySubject: "artist-provenance",
      },
      authoredAt: "2026-07-01T00:00:00.000Z",
      createdBySubject: "artist-provenance",
      currentRevisionNumber: 1,
      firstPublishedAt: "2026-07-10T00:00:00.000Z",
      publicationUrls: ["https://portfolio.example/spring"],
      status: "draft",
      title: "봄의 초상",
      workspaceId: "workspace-a",
      monitoringEnabled: false,
      monitoringIntervalMinutes: 1440,
    });
    expect(revised.json()).toMatchObject({
      aiDisclosure: {
        classification: "ai_assisted",
        declaredBySubject: "artist-editor",
        processNote: "색상 조합 검토",
        tools: ["Tool API"],
      },
      createdBySubject: "artist-provenance",
      currentRevisionNumber: 2,
      revisions: [
        expect.objectContaining({ revisionNumber: 1, title: "봄의 초상" }),
        expect.objectContaining({
          changedBySubject: "artist-editor",
          revisionNumber: 2,
          title: "봄의 초상 공개본",
        }),
      ],
    });
    expect(fetched.json()).toEqual(revised.json());
    expect(listed.json()).toMatchObject({
      items: [expect.objectContaining({ title: "봄의 초상 공개본" })],
      nextCursor: null,
    });
    expect(monitoringConfigured.json()).toMatchObject({
      currentRevisionNumber: 2,
      monitoringConfigurationChangedBySubject: "monitoring-editor",
      monitoringEnabled: false,
      monitoringIntervalMinutes: 360,
    });
  });

  it("freezes consented server activity facts for one named reviewer", async () => {
    const app = createServer();
    apps.push(app);
    const applicantHeaders = {
      "x-development-subject": "disclosure-applicant",
    };
    const workspaceResponse = await app.inject({
      body: { partyRef: "party-t12", name: "공개되면 안 되는 작업공간 이름" },
      headers: applicantHeaders,
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = workspaceResponse.json<WorkspaceResponse>();
    const workResponse = await app.inject({
      body: {
        authoredAt: "2020-01-01T00:00:00.000Z",
        firstPublishedAt: "2020-01-02T00:00:00.000Z",
        publicationUrls: ["https://claimed.example.test/private"],
        title: "공개되면 안 되는 작품 제목",
      },
      headers: {
        ...applicantHeaders,
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url: "/v1/works",
    });
    const work = workResponse.json<WorkResponse>();
    await app.inject({
      body: { title: "공개되면 안 되는 개정 제목" },
      headers: {
        ...applicantHeaders,
        "x-workspace-id": workspace.id,
      },
      method: "PATCH",
      url: `/v1/works/${work.id}`,
    });

    const createdResponse = await app.inject({
      body: {
        consentAcknowledged: true,
        purpose: "ans_certification",
        reviewerIssuer: "urn:artist-guild:development",
        reviewerSubject: "ans-reviewer",
      },
      headers: applicantHeaders,
      method: "POST",
      url: "/v1/activity-disclosures",
    });
    const created =
      createdResponse.json<CreateSubjectActivityDisclosureResponse>();
    const serialized = JSON.stringify(created.disclosure);
    const wrongReviewer = await app.inject({
      headers: {
        "x-activity-disclosure-token": created.accessToken,
        "x-development-subject": "different-reviewer",
      },
      method: "GET",
      url: `/v1/activity-disclosures/${created.disclosure.id}`,
    });
    const reviewed = await app.inject({
      headers: {
        "x-activity-disclosure-token": created.accessToken,
        "x-development-subject": "ans-reviewer",
      },
      method: "GET",
      url: `/v1/activity-disclosures/${created.disclosure.id}`,
    });
    const listed = await app.inject({
      headers: applicantHeaders,
      method: "GET",
      url: "/v1/activity-disclosures",
    });
    const revoked = await app.inject({
      headers: applicantHeaders,
      method: "DELETE",
      url: `/v1/activity-disclosures/${created.disclosure.id}`,
    });
    const reviewedAfterRevocation = await app.inject({
      headers: {
        "x-activity-disclosure-token": created.accessToken,
        "x-development-subject": "ans-reviewer",
      },
      method: "GET",
      url: `/v1/activity-disclosures/${created.disclosure.id}`,
    });

    expect(workspaceResponse.statusCode).toBe(201);
    expect(workResponse.statusCode).toBe(201);
    expect(createdResponse.statusCode).toBe(201);
    expect(createdResponse.headers["cache-control"]).toBe("private, no-store");
    expect(created.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(created.disclosure).toMatchObject({
      applicant: {
        issuer: "urn:artist-guild:development",
        subject: "disclosure-applicant",
      },
      legalMeaning: "server_recorded_activity_not_rights_ownership",
      reviewer: {
        issuer: "urn:artist-guild:development",
        subject: "ans-reviewer",
      },
    });
    expect(created.disclosure.facts.workRegistrations).toEqual([
      expect.objectContaining({
        createdBySubject: "disclosure-applicant",
        revisions: [
          expect.objectContaining({
            changedBySubject: "disclosure-applicant",
            revisionNumber: 1,
          }),
          expect.objectContaining({
            changedBySubject: "disclosure-applicant",
            revisionNumber: 2,
          }),
        ],
      }),
    ]);
    for (const excluded of [
      "authoredAt",
      "firstPublishedAt",
      "publicationUrls",
      workspace.id,
      work.id,
      "공개되면 안 되는 작업공간 이름",
      "공개되면 안 되는 작품 제목",
      "공개되면 안 되는 개정 제목",
      "https://claimed.example.test/private",
    ]) {
      expect(serialized).not.toContain(excluded);
    }
    expect(wrongReviewer.statusCode).toBe(403);
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json<SubjectActivityDisclosureResponse>()).toEqual(
      created.disclosure,
    );
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({
      items: [{ id: created.disclosure.id, status: "active" }],
    });
    expect(JSON.stringify(listed.json())).not.toContain(created.accessToken);
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json()).toHaveProperty("revokedAt");
    expect(reviewedAfterRevocation.statusCode).toBe(403);
  });

  it("schedules, cancels, and completes owner-confirmed workspace deletion", async () => {
    const context = createAppContext({
      workspaceDeletionOptions: { gracePeriodMs: 0 },
    });
    const app = createServer({ context });
    apps.push(app);
    const authHeaders = { "x-development-subject": "deletion-owner" };
    const createdWorkspace = await app.inject({
      body: { partyRef: "party-t13", name: "삭제 검증 작업공간" },
      headers: authHeaders,
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = createdWorkspace.json<WorkspaceResponse>();
    const workspaceHeaders = {
      ...authHeaders,
      "x-workspace-id": workspace.id,
    };
    const scheduled = await app.inject({
      body: { confirmation: workspace.id },
      headers: authHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/deletion-requests`,
    });
    const firstRequest = scheduled.json<WorkspaceDeletionRequestResponse>();
    const blockedWork = await app.inject({
      body: { title: "예약 뒤 생성 차단" },
      headers: workspaceHeaders,
      method: "POST",
      url: "/v1/works",
    });
    const cancelled = await app.inject({
      headers: authHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/deletion-requests/${firstRequest.id}/cancel`,
    });
    const workAfterCancel = await app.inject({
      body: { title: "취소 뒤 생성 허용" },
      headers: workspaceHeaders,
      method: "POST",
      url: "/v1/works",
    });
    const rescheduled = await app.inject({
      body: { confirmation: workspace.id },
      headers: authHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/deletion-requests`,
    });
    const secondRequest = rescheduled.json<WorkspaceDeletionRequestResponse>();
    const completed = await app.inject({
      headers: authHeaders,
      method: "POST",
      url: `/v1/workspaces/${workspace.id}/deletion-requests/${secondRequest.id}/execute`,
    });
    const fetched = await app.inject({
      headers: authHeaders,
      method: "GET",
      url: `/v1/workspaces/${workspace.id}/deletion-requests/${secondRequest.id}`,
    });

    expect(scheduled.statusCode).toBe(201);
    expect(firstRequest).toMatchObject({
      attempts: 0,
      policyVersion: "workspace-deletion-v1",
      status: "scheduled",
      workspaceId: workspace.id,
    });
    expect(blockedWork.statusCode).toBe(409);
    expect(cancelled.json()).toMatchObject({ status: "cancelled" });
    expect(workAfterCancel.statusCode).toBe(201);
    expect(completed.json()).toMatchObject({ attempts: 1, status: "completed" });
    expect(fetched.json()).toEqual(completed.json());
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
    const captureObjects = new InMemoryVaultObjectStore({
      downloadUrlPrefix: "/v1/case-captures",
    });
    const context = createAppContext({
      caseCaptureDownloadObjectStore: captureObjects,
      caseCaptureDownloadTtlMs: 60_000,
      caseCaptureProcessor: {
        objectStore: {
          async store(input) {
            const key = `case-captures/${input.captureId}/${input.sha256}.snapshot`;
            await captureObjects.storeObject!({
              body: input.bytes,
              contentType: input.contentType,
              objectKey: key,
            });
            return key;
          },
        },
        provider: {
          async capture(sourceUrl) {
            return {
              bytes: new TextEncoder().encode("<html>API capture</html>"),
              contentType: "text/html",
              finalUrl: sourceUrl,
              httpStatus: 200,
            };
          },
        },
      },
    });
    const app = createServer({ context });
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
    const fetchedDetection = await app.inject({
      headers,
      method: "GET",
      url: `/v1/detections/${detection.id}`,
    });
    const fetchedCase = await app.inject({
      headers,
      method: "GET",
      url: `/v1/cases/${rightsCase.id}`,
    });
    const hiddenCase = await app.inject({
      headers: { "x-workspace-id": "workspace-other" },
      method: "GET",
      url: `/v1/cases/${rightsCase.id}`,
    });
    const captureRequested = await app.inject({
      body: {},
      headers: {
        ...headers,
        "x-development-subject": "capture-artist",
      },
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const firstCapture = captureRequested.json<CaseCaptureResponse>();
    await context.caseCaptureService.execute(
      "workspace-core",
      firstCapture.id,
    );
    const captureDownloadResponse = await app.inject({
      headers: {
        ...headers,
        "x-development-subject": "capture-artist",
      },
      method: "POST",
      url: `/v1/case-captures/${firstCapture.id}/download`,
    });
    const captureDownload =
      captureDownloadResponse.json<CreateCaseCaptureDownloadResponse>();
    const captureContent = await app.inject({
      headers,
      method: "GET",
      url: captureDownload.target.url,
    });
    const artifactDownloadResponse = await app.inject({
      headers: {
        ...headers,
        "x-development-subject": "capture-artist",
      },
      method: "POST",
      url: `/v1/case-captures/${firstCapture.id}/artifacts/snapshot/download`,
    });
    const artifactDownload =
      artifactDownloadResponse.json<CreateCaseCaptureArtifactDownloadResponse>();
    const artifactContent = await app.inject({
      headers,
      method: "GET",
      url: artifactDownload.target.url,
    });
    const captureEvidenceResponse = await app.inject({
      headers: {
        ...headers,
        "x-development-subject": "capture-artist",
      },
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/evidence-packages`,
    });
    const captureEvidence =
      captureEvidenceResponse.json<EvidencePackageResponse>();
    const captureEvidenceArchive = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${captureEvidence.id}/archive.zip`,
    });
    const recaptureRequested = await app.inject({
      body: { captureType: "browser_screenshot" },
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const listedCaptures = await app.inject({
      headers,
      method: "GET",
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const firstCapturePage = await app.inject({
      headers,
      method: "GET",
      query: { limit: "1" },
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const firstCapturePageBody = firstCapturePage.json<{
      items: CaseCaptureResponse[];
      nextCursor: null | string;
    }>();
    const secondCapturePage = await app.inject({
      headers,
      method: "GET",
      query: { cursor: firstCapturePageBody.nextCursor!, limit: "1" },
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const tamperedCaptureCursor = await app.inject({
      headers,
      method: "GET",
      query: { cursor: `${firstCapturePageBody.nextCursor}x`, limit: "1" },
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const crossScopeCursor = await app.inject({
      headers,
      method: "GET",
      query: { cursor: firstCapturePageBody.nextCursor!, limit: "1" },
      url: "/v1/cases",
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
    expect(fetchedDetection.json()).toMatchObject({
      id: detection.id,
      reviewStatus: "suspected_infringement",
    });
    expect(fetchedCase.json()).toMatchObject({
      id: rightsCase.id,
      status: "reviewing",
    });
    expect(hiddenCase.statusCode).toBe(404);
    expect(captureRequested.statusCode).toBe(202);
    expect(captureDownloadResponse.statusCode).toBe(200);
    expect(captureDownload).toMatchObject({
      capture: { id: firstCapture.id, status: "captured" },
      target: { method: "GET" },
    });
    expect(captureContent.statusCode).toBe(200);
    expect(captureContent.headers["cache-control"]).toBe("private, no-store");
    expect(captureContent.headers["x-content-sha256"]).toBe(
      createHash("sha256").update(captureContent.rawPayload).digest("hex"),
    );
    expect(captureContent.body).toBe("<html>API capture</html>");
    expect(artifactDownloadResponse.statusCode).toBe(200);
    expect(artifactDownload).toMatchObject({
      artifact: { kind: "snapshot" },
      capture: { id: firstCapture.id },
    });
    expect(artifactContent.statusCode).toBe(200);
    expect(artifactContent.body).toBe("<html>API capture</html>");
    expect(artifactContent.headers["content-disposition"]).toContain(
      "snapshot.snapshot",
    );
    expect(captureEvidenceResponse.statusCode).toBe(201);
    expect(captureEvidence.manifest.captures[0]?.artifacts).toEqual([
      expect.objectContaining({ kind: "snapshot" }),
    ]);
    expect(captureEvidenceArchive.statusCode).toBe(200);
    expect(captureEvidenceArchive.rawPayload.toString("latin1")).toContain(
      "originals/case-captures/",
    );
    expect(captureEvidenceArchive.rawPayload.toString("latin1")).toContain(
      "response.snapshot",
    );
    expect(firstCapture).toMatchObject({
      caseId: rightsCase.id,
      captureType: "http_snapshot",
      requestedBySubject: "capture-artist",
      sourceUrl: "https://example.com/copied",
      status: "requested",
      versionNumber: 1,
    });
    expect(recaptureRequested.json()).toMatchObject({
      captureType: "browser_screenshot",
      status: "requested",
      versionNumber: 2,
    });
    expect(listedCaptures.json()).toMatchObject({
      items: [
        expect.objectContaining({
          captureType: "browser_screenshot",
          versionNumber: 2,
        }),
        expect.objectContaining({
          captureType: "http_snapshot",
          versionNumber: 1,
        }),
      ],
      nextCursor: null,
    });
    expect(firstCapturePageBody).toMatchObject({
      items: [expect.objectContaining({ versionNumber: 2 })],
      nextCursor: expect.any(String),
    });
    expect(secondCapturePage.json()).toMatchObject({
      items: [expect.objectContaining({ versionNumber: 1 })],
      nextCursor: null,
    });
    expect(tamperedCaptureCursor.statusCode).toBe(400);
    expect(crossScopeCursor.statusCode).toBe(400);
  });

  it("requires owner approval and a bounded secret namespace for live-page capture", async () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    const context = createAppContext({
      caseCaptureProcessor: {
        approvedLivePageProvider: {
          async capture({ sourceUrl }) {
            return {
              artifacts: [
                {
                  bytes: new TextEncoder().encode("<!doctype html><html><body>live</body></html>"),
                  contentType: "text/html",
                  kind: "dom" as const,
                },
                {
                  bytes: new TextEncoder().encode("%PDF-1.4\n%%EOF\n"),
                  contentType: "application/pdf",
                  kind: "pdf" as const,
                },
                {
                  bytes: new TextEncoder().encode('{"headers":{"content-type":["text/html"]}}\n'),
                  contentType: "application/json",
                  kind: "response_headers" as const,
                },
              ],
              browserRenderer: "live-api-test-v1",
              bytes: png,
              contentType: "image/png",
              finalUrl: sourceUrl,
              httpStatus: 200,
              screenshotHeight: 900,
              screenshotWidth: 1440,
            };
          },
        },
        objectStore: {
          async store(input) {
            return `live/${input.captureId}/${input.sha256}.png`;
          },
        },
        provider: {
          async capture() {
            throw new Error("public provider should not run");
          },
        },
      },
      caseCaptureServiceOptions: {
        liveCaptureSecretReferencePrefix:
          "aws-secrets-manager:artist-guild/capture-sessions/",
      },
    });
    const app = createServer({ context });
    apps.push(app);
    const subject = "live-capture-owner";
    const workspaceResponse = await app.inject({
      body: { partyRef: "party-t14", name: "로그인 증거 수집" },
      headers: { "x-development-subject": subject },
      method: "POST",
      url: "/v1/workspaces",
    });
    const workspace = workspaceResponse.json<WorkspaceResponse>();
    const headers = {
      "x-development-subject": subject,
      "x-workspace-id": workspace.id,
    };
    const workResponse = await app.inject({
      body: { title: "로그인 캡처 작품" }, headers, method: "POST", url: "/v1/works",
    });
    const work = workResponse.json<WorkResponse>();
    await app.inject({
      body: { status: "active" }, headers, method: "PATCH", url: `/v1/works/${work.id}/status`,
    });
    const detectionResponse = await app.inject({
      body: {
        matchType: "exact",
        provider: "live-capture-test",
        sourceUrl: "https://protected.example.org/account",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const detection = detectionResponse.json<DetectionResponse>();
    await app.inject({
      body: { status: "suspected_infringement" }, headers, method: "PATCH", url: `/v1/detections/${detection.id}/review`,
    });
    const caseResponse = await app.inject({
      body: { detectionId: detection.id }, headers, method: "POST", url: "/v1/cases",
    });
    const rightsCase = caseResponse.json<RightsCaseResponse>();
    const approvalExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    const rejectedReference = await app.inject({
      body: {
        approvalExpiresAt,
        approvalReason: "보호된 침해 증거 화면의 수집을 승인합니다.",
        riskAcknowledged: true,
        sessionSecretReference: "env:APPLICATION_DATABASE_PASSWORD",
        sourceUrl: rightsCase.subjectUrl,
      },
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/live-captures`,
    });
    const requested = await app.inject({
      body: {
        approvalExpiresAt,
        approvalReason: "보호된 침해 증거 화면의 수집을 승인합니다.",
        riskAcknowledged: true,
        sessionSecretReference:
          "aws-secrets-manager:artist-guild/capture-sessions/session-api-1",
        sourceUrl: rightsCase.subjectUrl,
      },
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/live-captures`,
    });
    const capture = requested.json<CaseCaptureResponse>();
    const completed = await context.caseCaptureService.execute(
      workspace.id,
      capture.id,
    );

    expect(rejectedReference.statusCode).toBe(403);
    expect(requested.statusCode).toBe(202);
    expect(capture).toMatchObject({
      approvedBySubject: subject,
      captureType: "authenticated_browser_screenshot",
      status: "requested",
    });
    expect(capture).not.toHaveProperty("sessionSecretReference");
    expect(completed).toMatchObject({
      browserRenderer: "live-api-test-v1",
      status: "captured",
    });
    expect(completed.artifacts?.map((artifact) => artifact.kind)).toEqual([
      "dom",
      "pdf",
      "response_headers",
      "screenshot",
    ]);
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

  it("issues licenses and authorizes detections only while accepted and effective", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "artist-licensor",
      "x-workspace-id": "workspace-license",
    };
    const createdWork = await app.inject({
      body: { title: "라이선스 작품" },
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
        buyerEmail: "buyer@example.com",
        buyerName: "예시 구매자",
        domains: [
          {
            domain: "Licensed.Example.",
            includeSubdomains: true,
          },
        ],
        externalReference: "contract-2026-001",
        terms: {
          allowAiTraining: false,
          allowMerchandise: true,
          allowModification: false,
          allowRedistribution: false,
          allowSublicensing: false,
          amountMicros: "250000000",
          creditRequired: true,
          creditText: "작가명 표기",
          currency: "KRW",
          exclusive: false,
          media: ["웹"],
          paymentStatus: "paid",
          quantityLimit: 500,
          territories: ["KR"],
          usageType: "commercial",
        },
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2030-01-01T00:00:00.000Z",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/licenses",
    });
    const license = created.json<LicenseResponse>();
    const beforeAcceptance = await app.inject({
      body: {
        matchType: "exact",
        provider: "provider-license",
        sourceUrl: "https://licensed.example/before",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });

    const issued = await app.inject({
      body: { status: "issued" },
      headers,
      method: "PATCH",
      url: `/v1/licenses/${license.id}/status`,
    });
    const createdAcceptance = await app.inject({
      body: { expiresInSeconds: 3_600 },
      headers,
      method: "POST",
      url: `/v1/licenses/${license.id}/acceptance-sessions`,
    });
    const acceptanceSession =
      createdAcceptance.json<CreateLicenseAcceptanceSessionResponse>();
    const publicAcceptanceUrl = acceptanceSession.publicPath;
    const missingAcceptanceToken = await app.inject({
      method: "GET",
      url: publicAcceptanceUrl,
    });
    const invalidAcceptanceToken = await app.inject({
      headers: { authorization: "Bearer invalid-token" },
      method: "GET",
      url: publicAcceptanceUrl,
    });
    const viewedAcceptance = await app.inject({
      headers: {
        authorization: `Bearer ${acceptanceSession.accessToken}`,
      },
      method: "GET",
      url: publicAcceptanceUrl,
    });
    const rejectedSigner = await app.inject({
      body: {
        consent: true,
        signerEmail: "other@example.com",
        signerName: "다른 구매자",
      },
      headers: {
        authorization: `Bearer ${acceptanceSession.accessToken}`,
      },
      method: "POST",
      url: `${publicAcceptanceUrl}/accept`,
    });
    const acceptedViewResponse = await app.inject({
      body: {
        consent: true,
        signerEmail: "buyer@example.com",
        signerName: "예시 구매자",
      },
      headers: {
        authorization: `Bearer ${acceptanceSession.accessToken}`,
      },
      method: "POST",
      url: `${publicAcceptanceUrl}/accept`,
    });
    const acceptedView =
      acceptedViewResponse.json<PublicLicenseAcceptanceViewResponse>();
    const replayedAcceptance = await app.inject({
      body: {
        consent: true,
        signerEmail: "buyer@example.com",
        signerName: "예시 구매자",
      },
      headers: {
        authorization: `Bearer ${acceptanceSession.accessToken}`,
      },
      method: "POST",
      url: `${publicAcceptanceUrl}/accept`,
    });
    const listedAcceptances = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${license.id}/acceptance-sessions`,
    });
    const accepted = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${license.id}`,
    });
    const reclassified = await app.inject({
      headers,
      method: "POST",
      url: `/v1/licenses/${license.id}/reclassify`,
    });
    const reclassifiedDetections = await app.inject({
      headers,
      method: "GET",
      url: `/v1/detections?workId=${work.id}`,
    });
    const authorized = await app.inject({
      body: {
        matchType: "partial",
        provider: "provider-license",
        sourceUrl: "https://cdn.licensed.example/accepted",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const renewed = await app.inject({
      body: {},
      headers,
      method: "POST",
      url: `/v1/licenses/${license.id}/renewals`,
    });
    const renewal = renewed.json<LicenseResponse>();
    const renewalChain = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${renewal.id}/renewals`,
    });
    const duplicateRenewal = await app.inject({
      body: {},
      headers,
      method: "POST",
      url: `/v1/licenses/${license.id}/renewals`,
    });
    const revoked = await app.inject({
      body: { note: "계약 해지", status: "revoked" },
      headers,
      method: "PATCH",
      url: `/v1/licenses/${license.id}/status`,
    });
    const afterRevocation = await app.inject({
      body: {
        matchType: "similar",
        provider: "provider-license",
        sourceUrl: "https://cdn.licensed.example/revoked",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses?workId=${work.id}`,
    });
    const fetched = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${license.id}`,
    });

    expect(created.statusCode).toBe(201);
    expect(license).toMatchObject({
      buyerName: "예시 구매자",
      createdBySubject: "artist-licensor",
      domains: [
        {
          domain: "licensed.example",
          includeSubdomains: true,
        },
      ],
      effectivityStatus: "inactive",
      renewalRootLicenseId: license.id,
      revisionNumber: 1,
      status: "draft",
    });
    expect(beforeAcceptance.json()).toMatchObject({
      reviewStatus: "pending",
    });
    expect(issued.json()).toMatchObject({ status: "issued" });
    expect(createdAcceptance.statusCode).toBe(201);
    expect(createdAcceptance.headers["cache-control"]).toBe(
      "private, no-store",
    );
    expect(acceptanceSession).toMatchObject({
      buyerEmail: "buyer@example.com",
      licenseId: license.id,
      licenseRevisionNumber: 1,
      signatureMethod: "clickwrap",
      status: "pending",
    });
    expect(acceptanceSession.accessToken).toHaveLength(43);
    expect(missingAcceptanceToken.statusCode).toBe(403);
    expect(missingAcceptanceToken.headers["cache-control"]).toBe(
      "private, no-store",
    );
    expect(invalidAcceptanceToken.statusCode).toBe(403);
    expect(viewedAcceptance.json()).toMatchObject({
      consentText: expect.stringContaining("라이선스를 수락합니다"),
      licenseSnapshot: { id: license.id, status: "issued" },
      session: { id: acceptanceSession.id, status: "pending" },
      workTitle: "라이선스 작품",
    });
    expect(JSON.stringify(viewedAcceptance.json())).not.toContain(
      acceptanceSession.accessToken,
    );
    expect(rejectedSigner.statusCode).toBe(400);
    expect(acceptedViewResponse.statusCode).toBe(200);
    expect(acceptedView.session).toMatchObject({
      acceptedByEmail: "buyer@example.com",
      acceptedByName: "예시 구매자",
      status: "accepted",
    });
    expect(acceptedView.session).not.toHaveProperty("acceptedClientIp");
    expect(acceptedView.session).not.toHaveProperty("acceptedUserAgent");
    expect(acceptedView.session).not.toHaveProperty("createdBySubject");
    expect(acceptedView.licenseSnapshot).not.toHaveProperty(
      "createdBySubject",
    );
    expect(acceptedView.licenseSnapshot).not.toHaveProperty(
      "issuedBySubject",
    );
    expect(replayedAcceptance.json()).toEqual(acceptedView);
    expect(
      listedAcceptances.json<ListLicenseAcceptanceSessionsResponse>(),
    ).toMatchObject({
      items: [
        expect.objectContaining({
          id: acceptanceSession.id,
          status: "accepted",
        }),
      ],
      nextCursor: null,
    });
    expect(JSON.stringify(listedAcceptances.json())).not.toContain(
      acceptanceSession.accessToken,
    );
    expect(listedAcceptances.json()).not.toHaveProperty("tokenHash");
    expect(accepted.json()).toMatchObject({
      acceptedBySubject: `license-acceptance-session:${acceptanceSession.id}`,
      effectivityStatus: "active",
      status: "accepted",
    });
    expect(reclassified.json()).toEqual({ authorized: 1, scanned: 1 });
    expect(reclassifiedDetections.json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          id: beforeAcceptance.json<DetectionResponse>().id,
          reviewStatus: "authorized",
        }),
      ]),
    });
    expect(authorized.json()).toMatchObject({
      reviewNote: `유효한 라이선스 자동 판정: ${license.id} (licensed.example)`,
      reviewStatus: "authorized",
    });
    expect(renewed.statusCode).toBe(201);
    expect(renewal).toMatchObject({
      buyerName: license.buyerName,
      renewedFromLicenseId: license.id,
      renewalRootLicenseId: license.id,
      revisionNumber: 2,
      status: "draft",
      validFrom: license.validUntil,
    });
    expect(renewalChain.json()).toMatchObject({
      items: [
        expect.objectContaining({ id: license.id, revisionNumber: 1 }),
        expect.objectContaining({ id: renewal.id, revisionNumber: 2 }),
      ],
      nextCursor: null,
    });
    expect(duplicateRenewal.statusCode).toBe(409);
    expect(revoked.json()).toMatchObject({
      effectivityStatus: "revoked",
      revocationReason: "계약 해지",
      status: "revoked",
    });
    expect(afterRevocation.json()).toMatchObject({
      reviewStatus: "pending",
    });
    expect(listed.json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ id: license.id }),
        expect.objectContaining({ id: renewal.id }),
      ]),
      nextCursor: null,
    });
    expect(fetched.json()).toMatchObject({
      id: license.id,
      status: "revoked",
    });
  });

  it("reuses versioned license templates and preserves the selected revision", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "template-artist",
      "x-workspace-id": "workspace-license-template",
    };
    const workResponse = await app.inject({
      body: { title: "템플릿 적용 작품" },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const work = workResponse.json<WorkResponse>();
    const terms = {
      allowAiTraining: false,
      allowMerchandise: true,
      allowModification: false,
      allowRedistribution: false,
      allowSublicensing: false,
      amountMicros: "30000000",
      creditRequired: true,
      currency: "KRW",
      exclusive: false,
      media: ["웹"],
      paymentStatus: "paid",
      territories: ["KR"],
      usageType: "commercial",
    } as const;
    const created = await app.inject({
      body: {
        defaultValidityDays: 30,
        domains: [{ domain: "Template.Example.", includeSubdomains: true }],
        name: "웹 상업 기본",
        terms,
      },
      headers,
      method: "POST",
      url: "/v1/license-templates",
    });
    const template = created.json<LicenseTemplateResponse>();
    const revised = await app.inject({
      body: { defaultValidityDays: 45, description: "캠페인 기본 조건" },
      headers: {
        ...headers,
        "x-development-subject": "template-editor",
      },
      method: "PATCH",
      url: `/v1/license-templates/${template.id}`,
    });
    const detail = await app.inject({
      headers,
      method: "GET",
      url: `/v1/license-templates/${template.id}`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: "/v1/license-templates",
    });
    const licenseResponse = await app.inject({
      body: {
        buyerName: "템플릿 구매자",
        templateId: template.id,
        validFrom: "2026-08-01T00:00:00.000Z",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/licenses",
    });
    const license = licenseResponse.json<LicenseResponse>();

    expect(created.statusCode).toBe(201);
    expect(revised.json()).toMatchObject({
      currentRevisionNumber: 2,
      defaultValidityDays: 45,
      revisions: [
        expect.objectContaining({ revisionNumber: 1 }),
        expect.objectContaining({
          changedBySubject: "template-editor",
          revisionNumber: 2,
        }),
      ],
    });
    expect(detail.json()).toEqual(revised.json());
    expect(listed.json()).toMatchObject({
      items: [expect.objectContaining({ id: template.id })],
      nextCursor: null,
    });
    expect(licenseResponse.statusCode).toBe(201);
    expect(license).toMatchObject({
      domains: [{ domain: "template.example", includeSubdomains: true }],
      templateId: template.id,
      templateRevisionNumber: 2,
      terms: { amountMicros: "30000000" },
      validFrom: "2026-08-01T00:00:00.000Z",
      validUntil: "2026-09-15T00:00:00.000Z",
    });
  });

  it("issues immutable license documents and downloads the verified PDF", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.4\nlicense\n%%EOF\n");
    const context = createAppContext({
      licensePdfRenderer: {
        rendererVersion: "api-license-pdf-test-v1",
        render: async () => pdfBytes,
      },
    });
    const app = createServer({ context });
    apps.push(app);
    const headers = {
      "x-development-subject": "license-artist",
      "x-workspace-id": "workspace-license-document-api",
    };
    const workResponse = await app.inject({
      body: { title: "라이선스 문서 작품" },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const work = workResponse.json<WorkResponse>();
    const licenseResponse = await app.inject({
      body: {
        buyerName: "문서 구매자",
        domains: [],
        terms: {
          allowAiTraining: false,
          allowMerchandise: true,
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
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2030-01-01T00:00:00.000Z",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/licenses",
    });
    const license = licenseResponse.json<LicenseResponse>();
    await app.inject({
      body: { status: "issued" },
      headers,
      method: "PATCH",
      url: `/v1/licenses/${license.id}/status`,
    });
    const created = await app.inject({
      headers,
      method: "POST",
      url: `/v1/licenses/${license.id}/documents`,
    });
    const document = created.json<LicenseDocumentResponse>();
    const duplicate = await app.inject({
      headers: {
        ...headers,
        "x-development-subject": "another-artist",
      },
      method: "POST",
      url: `/v1/licenses/${license.id}/documents`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/licenses/${license.id}/documents`,
    });
    const fetched = await app.inject({
      headers,
      method: "GET",
      url: `/v1/license-documents/${document.id}`,
    });
    const downloaded = await app.inject({
      headers,
      method: "GET",
      url: `/v1/license-documents/${document.id}/document.pdf`,
    });

    expect(created.statusCode).toBe(201);
    expect(document).toMatchObject({
      createdBySubject: "license-artist",
      licenseId: license.id,
      licenseRevisionNumber: 1,
      licenseSnapshot: { status: "issued" },
      rendererVersion: "api-license-pdf-test-v1",
      workId: work.id,
    });
    expect(duplicate.json()).toEqual(document);
    expect(listed.json()).toMatchObject({ items: [document], nextCursor: null });
    expect(fetched.json()).toEqual(document);
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.rawPayload).toEqual(Buffer.from(pdfBytes));
    expect(downloaded.headers).toMatchObject({
      "cache-control": "private, no-store",
      "content-type": "application/pdf",
      etag: `"${document.documentSha256}"`,
      "x-content-type-options": "nosniff",
    });
  });

  it("creates immutable evidence manifests and downloads JSON, CSV, and PDF packages", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
    const timestampRequest = Uint8Array.from([0x30, 0x01, 0x01]);
    const timestampResponse = Uint8Array.from([0x30, 0x02, 0x01, 0x01]);
    const tsaSignerCertificate = Uint8Array.from([0x30, 0x01, 0x02]);
    const tsaIssuerCertificate = Uint8Array.from([0x30, 0x01, 0x03]);
    const tsaCrl = Uint8Array.from([0x30, 0x01, 0x04]);
    const context = createAppContext({
      evidencePdfRenderer: {
        render: async () => pdfBytes,
      },
      evidenceTimestampAuthority: {
        async timestamp(commitmentSha256, requestedAt) {
          return {
            authority: "api-test-tsa",
            certificateStatus: {
              checkedAt: requestedAt,
              crls: [
                {
                  contentBase64: Buffer.from(tsaCrl).toString("base64"),
                  nextUpdate: new Date(
                    Date.parse(requestedAt) + 86_400_000,
                  ).toISOString(),
                  sha256: createHash("sha256").update(tsaCrl).digest("hex"),
                  thisUpdate: requestedAt,
                },
              ],
              issuerCertificateBase64: Buffer.from(
                tsaIssuerCertificate,
              ).toString("base64"),
              issuerCertificateSha256: createHash("sha256")
                .update(tsaIssuerCertificate)
                .digest("hex"),
              method: "crl",
              signerCertificateBase64: Buffer.from(
                tsaSignerCertificate,
              ).toString("base64"),
              signerCertificateSha256: createHash("sha256")
                .update(tsaSignerCertificate)
                .digest("hex"),
              status: "good",
            },
            commitmentSha256,
            generatedAt: requestedAt,
            hashAlgorithm: "sha256",
            policyOid: "1.2.3.4",
            requestBase64: Buffer.from(timestampRequest).toString("base64"),
            requestSha256: createHash("sha256")
              .update(timestampRequest)
              .digest("hex"),
            responseBase64: Buffer.from(timestampResponse).toString("base64"),
            responseSha256: createHash("sha256")
              .update(timestampResponse)
              .digest("hex"),
            serialNumber: "0x1234",
            verifiedAt: requestedAt,
          };
        },
      },
    });
    const app = createServer({ context });
    apps.push(app);
    const headers = {
      "x-development-subject": "evidence-artist",
      "x-workspace-id": "workspace-evidence",
    };
    const createdWork = await app.inject({
      body: { description: "증거 패키지 검증", title: "증거 작품" },
      headers,
      method: "POST",
      url: "/v1/works",
    });
    const work = createdWork.json<WorkResponse>();
    const fileBytes = Buffer.concat([
      Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]),
      Buffer.from("evidence-original"),
    ]);
    const fileSha256 = createHash("sha256")
      .update(fileBytes)
      .digest("hex");
    const createdUpload = await app.inject({
      body: {
        clientSha256: fileSha256,
        contentType: "image/png",
        fileKind: "source",
        fileName: "증거-원본.png",
        sizeBytes: fileBytes.byteLength,
      },
      headers,
      method: "POST",
      url: `/v1/works/${work.id}/uploads`,
    });
    const upload = createdUpload.json<CreateVaultUploadResponse>();
    expect(upload.file).toMatchObject({
      visibility: "monitoring",
      visibilityChangedBySubject: "evidence-artist",
    });
    const privateVisibility = await app.inject({
      body: { visibility: "private" },
      headers,
      method: "PATCH",
      url: `/v1/vault/files/${upload.file.id}/visibility`,
    });
    expect(privateVisibility.statusCode).toBe(200);
    expect(privateVisibility.json()).toMatchObject({
      visibility: "private",
      visibilityChangedBySubject: "evidence-artist",
    });

    await app.inject({
      headers: {
        "content-type": "application/octet-stream",
        ...headers,
      },
      method: "PUT",
      payload: fileBytes,
      url: upload.target.url,
    });
    await app.inject({
      headers,
      method: "POST",
      url: `/v1/vault/uploads/${upload.file.id}/complete`,
    });
    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const recorded = await app.inject({
      body: {
        matchType: "exact",
        provider: "evidence-provider",
        sourceUrl: "https://evidence.example/copied-work",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/detections",
    });
    const detection = recorded.json<DetectionResponse>();

    await app.inject({
      body: {
        note: "계약 확인 필요",
        status: "suspected_infringement",
      },
      headers,
      method: "PATCH",
      url: `/v1/detections/${detection.id}/review`,
    });
    const createdCase = await app.inject({
      body: { detectionId: detection.id, note: "증거 보존" },
      headers,
      method: "POST",
      url: "/v1/cases",
    });
    const rightsCase = createdCase.json<RightsCaseResponse>();
    const createdLicense = await app.inject({
      body: {
        buyerName: "관련 구매자",
        domains: [
          { domain: "evidence.example", includeSubdomains: true },
        ],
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
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2030-01-01T00:00:00.000Z",
        workId: work.id,
      },
      headers,
      method: "POST",
      url: "/v1/licenses",
    });
    const license = createdLicense.json<LicenseResponse>();

    await app.inject({
      body: { status: "issued" },
      headers,
      method: "PATCH",
      url: `/v1/licenses/${license.id}/status`,
    });
    await app.inject({
      body: { status: "accepted" },
      headers,
      method: "PATCH",
      url: `/v1/licenses/${license.id}/status`,
    });
    const requestedCapture = await app.inject({
      body: {},
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/captures`,
    });
    const capture = requestedCapture.json<CaseCaptureResponse>();
    const createdResponse = await app.inject({
      body: {
        body: "라이선스 조건 협의를 제안합니다.",
        channel: "email",
        recipientAddress: "rights@evidence.example",
        responseType: "license_offer",
        subject: "작품 라이선스 제안",
      },
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/responses`,
    });
    const caseResponse = createdResponse.json<CaseResponseResponse>();
    await app.inject({
      headers,
      method: "POST",
      url: `/v1/case-responses/${caseResponse.id}/approve`,
    });
    const createdEvidence = await app.inject({
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/evidence-packages`,
    });
    const evidence = createdEvidence.json<EvidencePackageResponse>();
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/cases/${rightsCase.id}/evidence-packages`,
    });
    const fetched = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${evidence.id}`,
    });
    const jsonDownload = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${evidence.id}/manifest.json`,
    });
    const csvDownload = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${evidence.id}/manifest.csv`,
    });
    const pdfDownload = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${evidence.id}/document.pdf`,
    });
    const archiveDownload = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${evidence.id}/archive.zip`,
    });

    expect(createdEvidence.statusCode).toBe(201);
    expect(evidence).toMatchObject({
      caseId: rightsCase.id,
      createdBySubject: "evidence-artist",
      integrity: {
        algorithm: "hmac-sha256",
        manifestSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
        signature: expect.stringMatching(/^[a-f0-9]{64}$/u),
      },
      timestamp: {
        authority: "api-test-tsa",
        certificateStatus: {
          method: "crl",
          status: "good",
        },
        commitmentSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
        policyOid: "1.2.3.4",
        serialNumber: "0x1234",
      },
      manifest: {
        attachments: [],
        captures: [
          expect.objectContaining({
            id: capture.id,
            status: "requested",
            versionNumber: 1,
          }),
        ],
        files: [
          expect.objectContaining({
            fileName: "증거-원본.png",
            sha256: fileSha256,
          }),
        ],
        licenses: [expect.objectContaining({ id: license.id })],
        recordOrigins: {
          attachments: "user_submitted",
          case: "user_submitted",
          captures: "system_generated",
          detection: "provider_recorded",
          files: "system_generated",
          licenses: "user_submitted",
          responses: "user_submitted",
          work: "user_submitted",
        },
        responses: [
          expect.objectContaining({
            approvedBySubject: "evidence-artist",
            id: caseResponse.id,
            responseType: "license_offer",
            status: "approved",
          }),
        ],
        schemaVersion: 1,
      },
      workId: work.id,
    });
    expect(JSON.stringify(evidence.manifest)).not.toContain("objectKey");
    expect(listed.json()).toMatchObject({
      items: [
        expect.objectContaining({
          id: evidence.id,
          integrity: expect.objectContaining({
            manifestSha256: evidence.integrity.manifestSha256,
          }),
        }),
      ],
      nextCursor: null,
    });
    expect(fetched.json()).toEqual(evidence);
    expect(jsonDownload.statusCode).toBe(200);
    expect(jsonDownload.headers["content-disposition"]).toContain(
      `evidence-${evidence.id}.json`,
    );
    expect(jsonDownload.json()).toMatchObject({ id: evidence.id });
    expect(csvDownload.statusCode).toBe(200);
    expect(csvDownload.body).toContain("manifest_sha256");
    expect(csvDownload.body).toContain(fileSha256);
    expect(csvDownload.body).toContain("license_offer");
    expect(csvDownload.body).toContain("timestamp_certificate_status");
    expect(csvDownload.body).toContain("signer_certificate_sha256");
    expect(pdfDownload.statusCode).toBe(200);
    expect(pdfDownload.headers["content-type"]).toContain(
      "application/pdf",
    );
    expect(pdfDownload.rawPayload).toEqual(Buffer.from(pdfBytes));
    expect(archiveDownload.statusCode).toBe(200);
    expect(archiveDownload.rawPayload.toString("latin1")).toContain(
      "timestamp/request.tsq",
    );
    expect(archiveDownload.rawPayload.toString("latin1")).toContain(
      "timestamp/response.tsr",
    );
    expect(archiveDownload.rawPayload.toString("latin1")).toContain(
      "timestamp/certificate-status/signer.cer",
    );
    expect(archiveDownload.rawPayload.toString("latin1")).toContain(
      "timestamp/certificate-status/crl-01.crl",
    );
    expect(archiveDownload.headers).toMatchObject({
      "cache-control": "private, no-store",
      "content-type": "application/zip",
      "x-content-type-options": "nosniff",
      "x-manifest-sha256": evidence.integrity.manifestSha256,
    });
    expect(archiveDownload.rawPayload.subarray(0, 4).toString("hex")).toBe(
      "504b0304",
    );
    expect(archiveDownload.rawPayload.toString("utf8")).toContain(
      `\"id\": \"${evidence.id}\"`,
    );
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

  it("reconciles and preserves monitoring provider billing corrections", async () => {
    const calls = new InMemoryMonitoringProviderCallRepository();
    const billing = new InMemoryMonitoringProviderBillingRepository();
    await calls.start({
      id: "api-provider-call-1",
      monitoringRunId: "api-run-1",
      provider: "provider-a",
      requestedUnits: 1,
      startedAt: "2026-08-08T00:00:00.000Z",
      status: "started",
      unitType: "image_web_detection",
      updatedAt: "2026-08-08T00:00:00.000Z",
      workId: "work-1",
      workspaceId: "workspace-billing-api",
    });
    await calls.finish(
      "workspace-billing-api",
      "api-provider-call-1",
      {
        finishedAt: "2026-08-08T00:00:01.000Z",
        providerRequestId: "external-request-1",
        status: "succeeded",
        updatedAt: "2026-08-08T00:00:01.000Z",
      },
    );
    const app = createServer({
      context: createAppContext({
        monitoringProviderBillingRepository: billing,
        monitoringProviderCallRepository: calls,
      }),
    });
    apps.push(app);
    const headers = {
      "x-development-subject": "billing-owner",
      "x-workspace-id": "workspace-billing-api",
    };
    const billingImport = await app.inject({
      body: {
        periodEndedAt: "2026-08-08T23:59:59.000Z",
        periodStartedAt: "2026-08-08T00:00:00.000Z",
        provider: "provider-a",
        rows: [
          {
            amountMicros: "1000",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-api-line-1",
            providerRequestId: "external-request-1",
          },
        ],
        sourceReference: "invoice-api.csv",
        sourceSha256: "b".repeat(64),
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/billing-imports",
    });
    const repeatedImport = await app.inject({
      body: {
        periodEndedAt: "2026-08-08T23:59:59.000Z",
        periodStartedAt: "2026-08-08T00:00:00.000Z",
        provider: "provider-a",
        rows: [
          {
            amountMicros: "1000",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-api-line-1",
            providerRequestId: "external-request-1",
          },
        ],
        sourceReference: "invoice-api.csv",
        sourceSha256: "b".repeat(64),
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/billing-imports",
    });
    const importedId = billingImport.json().import.id as string;
    const listedImports = await app.inject({
      headers,
      method: "GET",
      url: "/v1/monitoring/billing-imports?provider=provider-a",
    });
    const importRows = await app.inject({
      headers,
      method: "GET",
      url: `/v1/monitoring/billing-imports/${importedId}/rows`,
    });
    const reconciled = await app.inject({
      body: {
        amountMicros: "1000",
        billableUnits: 1,
        currency: "KRW",
        status: "billed",
      },
      headers,
      method: "PUT",
      url: "/v1/monitoring/provider-calls/api-provider-call-1/billing",
    });
    const corrected = await app.inject({
      body: {
        correctionReason: "공급자 청구서 수정",
        note: "무료 허용량 적용",
        status: "not_billed",
      },
      headers: { ...headers, "idempotency-key": "api-correction-1" },
      method: "POST",
      url:
        "/v1/monitoring/provider-calls/api-provider-call-1/billing/corrections",
    });
    const retried = await app.inject({
      body: {
        correctionReason: "공급자 청구서 수정",
        note: "무료 허용량 적용",
        status: "not_billed",
      },
      headers: { ...headers, "idempotency-key": "api-correction-1" },
      method: "POST",
      url:
        "/v1/monitoring/provider-calls/api-provider-call-1/billing/corrections",
    });
    const conflictingRetry = await app.inject({
      body: {
        amountMicros: "2000",
        billableUnits: 1,
        correctionReason: "서로 다른 재시도",
        currency: "KRW",
        status: "billed",
      },
      headers: { ...headers, "idempotency-key": "api-correction-1" },
      method: "POST",
      url:
        "/v1/monitoring/provider-calls/api-provider-call-1/billing/corrections",
    });
    const missingIdempotencyKey = await app.inject({
      body: {
        correctionReason: "멱등 키 누락",
        status: "not_billed",
      },
      headers,
      method: "POST",
      url:
        "/v1/monitoring/provider-calls/api-provider-call-1/billing/corrections",
    });
    const history = await app.inject({
      headers,
      method: "GET",
      url: "/v1/monitoring/provider-calls/api-provider-call-1/billing",
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url:
        "/v1/monitoring/provider-calls" +
        "?from=2026-08-08T00%3A00%3A00.000Z" +
        "&to=2026-08-08T00%3A01%3A00.000Z" +
        "&providerRequestId=external-request-1",
    });

    expect(billingImport.statusCode).toBe(201);
    expect(billingImport.json()).toMatchObject({
      created: true,
      import: {
        matchedRowCount: 1,
        rowCount: 1,
      },
      rows: [
        {
          matchReason: "exact_request_id",
          matchStatus: "matched",
          matchedCallId: "api-provider-call-1",
          recommendedReconciliation: {
            amountMicros: "1000",
            billableUnits: 1,
            currency: "KRW",
            providerReference: "invoice-api-line-1",
            status: "billed",
          },
        },
      ],
    });
    expect(repeatedImport.statusCode).toBe(200);
    expect(repeatedImport.json()).toMatchObject({
      created: false,
      import: { id: importedId },
    });
    expect(listedImports.json()).toMatchObject({
      items: [{ id: importedId }],
      nextCursor: null,
    });
    expect(importRows.json()).toMatchObject({
      items: [{ importId: importedId, matchedCallId: "api-provider-call-1" }],
    });
    expect(reconciled.statusCode).toBe(200);
    expect(reconciled.json()).toMatchObject({ revisionNumber: 1 });
    expect(corrected.statusCode).toBe(200);
    expect(corrected.json()).toMatchObject({
      correctionReason: "공급자 청구서 수정",
      idempotencyKey: "api-correction-1",
      revisionNumber: 2,
      status: "not_billed",
      supersedesBillingRecordId: reconciled.json().id,
    });
    expect(retried.json()).toEqual(corrected.json());
    expect(conflictingRetry.statusCode).toBe(409);
    expect(missingIdempotencyKey.statusCode).toBe(400);
    expect(history.statusCode).toBe(200);
    expect(history.json()).toEqual({
      items: [corrected.json(), reconciled.json()],
    });
    expect(listed.json()).toMatchObject({
      items: [
        {
          billing: { id: corrected.json().id, revisionNumber: 2 },
          id: "api-provider-call-1",
          providerRequestId: "external-request-1",
        },
      ],
    });
  });

  it("manages configured monitoring provider billing fetch targets", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "billing-fetch-owner",
      "x-workspace-id": "workspace-billing-fetch-api",
    };
    const created = await app.inject({
      body: {
        authSecretReference: "env:PROVIDER_A_BILLING_TOKEN",
        endpointUrl: "https://billing-a.example/v1/export",
        intervalMs: 3_600_000,
        lookbackMs: 7_200_000,
        provider: "provider-a",
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/billing-fetch-configurations",
    });
    const configurationId = created.json().id as string;
    const listed = await app.inject({
      headers,
      method: "GET",
      url: "/v1/monitoring/billing-fetch-configurations",
    });
    const updated = await app.inject({
      body: { authSecretReference: null, enabled: false },
      headers,
      method: "PATCH",
      url:
        "/v1/monitoring/billing-fetch-configurations/" +
        configurationId,
    });
    const runs = await app.inject({
      headers,
      method: "GET",
      url:
        "/v1/monitoring/billing-fetch-runs" +
        `?configurationId=${configurationId}&limit=20`,
    });
    const duplicate = await app.inject({
      body: {
        endpointUrl: "https://billing-a.example/v2/export",
        provider: "provider-a",
      },
      headers,
      method: "POST",
      url: "/v1/monitoring/billing-fetch-configurations",
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      authSecretReference: "env:PROVIDER_A_BILLING_TOKEN",
      enabled: true,
      endpointUrl: "https://billing-a.example/v1/export",
      intervalMs: 3_600_000,
      lookbackMs: 7_200_000,
      provider: "provider-a",
      workspaceId: "workspace-billing-fetch-api",
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({
      items: [{ id: configurationId, provider: "provider-a" }],
      nextCursor: null,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      enabled: false,
      id: configurationId,
    });
    expect(updated.json()).not.toHaveProperty("authSecretReference");
    expect(runs.statusCode).toBe(200);
    expect(runs.json()).toEqual({ items: [], nextCursor: null });
    expect(duplicate.statusCode).toBe(409);
  });

  it("pages detections, cases and Vault files with endpoint-scoped keysets", async () => {
    const app = createServer();
    apps.push(app);
    const headers = { "x-workspace-id": "workspace-core-keyset-api" };
    const work = (
      await app.inject({
        body: { title: "핵심 목록 API keyset" },
        headers,
        method: "POST",
        url: "/v1/works",
      })
    ).json<WorkResponse>();
    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const detections: DetectionResponse[] = [];
    for (let index = 1; index <= 2; index += 1) {
      detections.push(
        (
          await app.inject({
            body: {
              matchType: "exact",
              provider: "keyset-api-provider",
              sourceUrl: `https://keyset-api.example/detection-${index}`,
              workId: work.id,
            },
            headers,
            method: "POST",
            url: "/v1/detections",
          })
        ).json<DetectionResponse>(),
      );
    }
    const firstDetectionPage = (
      await app.inject({
        headers,
        method: "GET",
        query: { limit: "1", workId: work.id },
        url: "/v1/detections",
      })
    ).json<{ items: DetectionResponse[]; nextCursor: string }>();
    const secondDetectionPage = (
      await app.inject({
        headers,
        method: "GET",
        query: {
          cursor: firstDetectionPage.nextCursor,
          limit: "1",
          workId: work.id,
        },
        url: "/v1/detections",
      })
    ).json<{ items: DetectionResponse[]; nextCursor: null }>();
    expect([
      ...firstDetectionPage.items,
      ...secondDetectionPage.items,
    ].map((item) => item.id).sort()).toEqual(
      detections.map((item) => item.id).sort(),
    );
    expect(secondDetectionPage.nextCursor).toBeNull();

    const cases: RightsCaseResponse[] = [];
    for (const detection of detections) {
      await app.inject({
        body: { status: "suspected_infringement" },
        headers,
        method: "PATCH",
        url: `/v1/detections/${detection.id}/review`,
      });
      cases.push(
        (
          await app.inject({
            body: { detectionId: detection.id },
            headers,
            method: "POST",
            url: "/v1/cases",
          })
        ).json<RightsCaseResponse>(),
      );
    }
    const firstCasePage = (
      await app.inject({
        headers,
        method: "GET",
        query: { limit: "1" },
        url: "/v1/cases",
      })
    ).json<{ items: RightsCaseResponse[]; nextCursor: string }>();
    const secondCasePage = (
      await app.inject({
        headers,
        method: "GET",
        query: { cursor: firstCasePage.nextCursor, limit: "1" },
        url: "/v1/cases",
      })
    ).json<{ items: RightsCaseResponse[]; nextCursor: null }>();
    expect([...firstCasePage.items, ...secondCasePage.items].map(
      (item) => item.id,
    ).sort()).toEqual(cases.map((item) => item.id).sort());
    expect(secondCasePage.nextCursor).toBeNull();

    const files = [];
    for (let index = 1; index <= 2; index += 1) {
      files.push(
        (
          await app.inject({
            body: {
              clientSha256: String(index).repeat(64),
              contentType: "image/png",
              fileKind: "source",
              fileName: `source-${index}.png`,
              sizeBytes: index,
            },
            headers,
            method: "POST",
            url: `/v1/works/${work.id}/uploads`,
          })
        ).json<CreateVaultUploadResponse>().file,
      );
    }
    const firstFilePage = (
      await app.inject({
        headers,
        method: "GET",
        query: { limit: "1" },
        url: `/v1/works/${work.id}/files`,
      })
    ).json<{ items: CreateVaultUploadResponse["file"][]; nextCursor: string }>();
    const secondFilePage = (
      await app.inject({
        headers,
        method: "GET",
        query: { cursor: firstFilePage.nextCursor, limit: "1" },
        url: `/v1/works/${work.id}/files`,
      })
    ).json<{ items: CreateVaultUploadResponse["file"][]; nextCursor: null }>();
    expect([...firstFilePage.items, ...secondFilePage.items].map(
      (item) => item.id,
    )).toEqual(files.map((item) => item.id));
    expect(secondFilePage.nextCursor).toBeNull();
  });

  it("records case counterparty details and an immutable terminal resolution", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "case-details-owner",
      "x-workspace-id": "workspace-case-details",
    };
    const work = (
      await app.inject({
        body: { title: "사건 상세 기록 작품" },
        headers,
        method: "POST",
        url: "/v1/works",
      })
    ).json<WorkResponse>();
    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const detection = (
      await app.inject({
        body: {
          matchType: "exact",
          provider: "case-details-provider",
          sourceUrl: "https://market.example/infringing-listing",
          workId: work.id,
        },
        headers,
        method: "POST",
        url: "/v1/detections",
      })
    ).json<DetectionResponse>();
    await app.inject({
      body: { status: "suspected_infringement" },
      headers,
      method: "PATCH",
      url: `/v1/detections/${detection.id}/review`,
    });
    const created = await app.inject({
      body: {
        counterparty: {
          email: "RIGHTS@MARKET.EXAMPLE",
          platform: "Market Example",
        },
        detectionId: detection.id,
      },
      headers,
      method: "POST",
      url: "/v1/cases",
    });
    const rightsCase = created.json<RightsCaseResponse>();
    const prematureResolution = await app.inject({
      body: {
        resolution: { outcome: "삭제 완료", reason: "권리 침해 확인" },
      },
      headers,
      method: "PATCH",
      url: `/v1/cases/${rightsCase.id}/details`,
    });
    await app.inject({
      body: { status: "reviewing" },
      headers,
      method: "PATCH",
      url: `/v1/cases/${rightsCase.id}/status`,
    });
    await app.inject({
      body: { status: "resolved" },
      headers,
      method: "PATCH",
      url: `/v1/cases/${rightsCase.id}/status`,
    });
    const resolved = await app.inject({
      body: {
        counterparty: {
          contactUrl: "https://market.example/contact",
          email: "rights@market.example",
          name: "권리 담당자",
          platform: "Market Example",
        },
        resolution: { outcome: "게시물 삭제 완료", reason: "권리 침해 확인" },
      },
      headers,
      method: "PATCH",
      url: `/v1/cases/${rightsCase.id}/details`,
    });
    const overwrite = await app.inject({
      body: {
        resolution: { outcome: "합의", reason: "다른 결과" },
      },
      headers,
      method: "PATCH",
      url: `/v1/cases/${rightsCase.id}/details`,
    });

    expect(created.statusCode).toBe(201);
    expect(rightsCase.counterparty).toEqual({
      email: "rights@market.example",
      platform: "Market Example",
    });
    expect(prematureResolution.statusCode).toBe(409);
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json()).toMatchObject({
      counterparty: {
        contactUrl: "https://market.example/contact",
        email: "rights@market.example",
        name: "권리 담당자",
        platform: "Market Example",
      },
      resolution: {
        outcome: "게시물 삭제 완료",
        reason: "권리 침해 확인",
        recordedBySubject: "case-details-owner",
      },
      status: "resolved",
    });
    expect(overwrite.statusCode).toBe(409);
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
    const processing = await app.inject({
      headers: { ...workspaceHeaders, "idempotency-key": "manual-vault-retry-1" },
      method: "POST",
      url: `/v1/vault/files/${upload.file.id}/reprocess`,
    });
    const processingDuplicate = await app.inject({
      headers: { ...workspaceHeaders, "idempotency-key": "manual-vault-retry-1" },
      method: "POST",
      url: `/v1/vault/files/${upload.file.id}/reprocess`,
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
    expect(processing.statusCode).toBe(202);
    expect(processing.json()).toMatchObject({ fileId: upload.file.id, stage: "malware_scan", status: "queued" });
    expect(processingDuplicate.json()).toMatchObject({ jobId: processing.json<{ jobId: string }>().jobId });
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

  it("accepts and quarantines versioned user-submitted case evidence", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "attachment-artist",
      "x-workspace-id": "workspace-case-attachment",
    };
    const work = (
      await app.inject({
        body: { title: "사건 첨부 API 작품" },
        headers,
        method: "POST",
        url: "/v1/works",
      })
    ).json<WorkResponse>();
    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const detection = (
      await app.inject({
        body: {
          matchType: "exact",
          provider: "attachment-api-provider",
          sourceUrl: "https://public.example.org/copied",
          workId: work.id,
        },
        headers,
        method: "POST",
        url: "/v1/detections",
      })
    ).json<DetectionResponse>();
    await app.inject({
      body: { status: "suspected_infringement" },
      headers,
      method: "PATCH",
      url: `/v1/detections/${detection.id}/review`,
    });
    const rightsCase = (
      await app.inject({
        body: { detectionId: detection.id },
        headers,
        method: "POST",
        url: "/v1/cases",
      })
    ).json<RightsCaseResponse>();
    const bytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x01,
    ]);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const created = await app.inject({
      body: {
        clientSha256: sha256,
        contentType: "image/png",
        fileName: "submitted.png",
        note: "브라우저 화면",
        sizeBytes: bytes.byteLength,
      },
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/evidence-attachments`,
    });
    const upload = created.json<CreateCaseEvidenceAttachmentResponse>();
    const unavailableDownload = await app.inject({
      headers,
      method: "POST",
      url: `/v1/case-evidence/attachments/${upload.attachment.id}/download`,
    });
    const unavailableContent = await app.inject({
      headers,
      method: "GET",
      url: `/v1/case-evidence/attachments/${upload.attachment.id}/content?token=not-approved`,
    });
    const stored = await app.inject({
      headers: {
        ...headers,
        "content-type": "application/octet-stream",
      },
      method: "PUT",
      payload: bytes,
      url: upload.target.url,
    });
    const completed = await app.inject({
      headers,
      method: "POST",
      url: `/v1/case-evidence/uploads/${upload.attachment.id}/complete`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/cases/${rightsCase.id}/evidence-attachments`,
    });

    expect(created.statusCode).toBe(201);
    expect(upload.target.url).toContain("/v1/case-evidence/uploads/");
    expect(stored.statusCode).toBe(204);
    expect(completed.json()).toMatchObject({
      createdBySubject: "attachment-artist",
      detectedContentType: "image/png",
      origin: "user_submitted",
      sha256,
      status: "quarantined",
      versionNumber: 1,
    });
    expect(completed.json()).not.toHaveProperty("uploadObjectKey");
    expect(listed.json()).toMatchObject({
      items: [expect.objectContaining({ id: upload.attachment.id })],
      nextCursor: null,
    });
    expect(unavailableDownload.statusCode).toBe(409);
    expect(unavailableContent.statusCode).toBe(409);
  });

  it("serves an approved case evidence download with attachment-safe headers", async () => {
    const context = createAppContext();
    const bytes = Buffer.from("approved-evidence-bytes");
    const attachment = {
      actualSizeBytes: bytes.byteLength,
      caseId: "case-download-api",
      clientSha256: createHash("sha256").update(bytes).digest("hex"),
      contentType: "image/png",
      createdAt: "2026-08-09T00:00:00.000Z",
      createdBySubject: "attachment-artist",
      evidenceStoredAt: "2026-08-09T00:01:00.000Z",
      expectedSizeBytes: bytes.byteLength,
      expiresAt: "2026-08-09T00:15:00.000Z",
      fileName: "제출 증거.png",
      id: "attachment-download-api",
      origin: "user_submitted" as const,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      status: "available" as const,
      updatedAt: "2026-08-09T00:01:00.000Z",
      versionNumber: 1,
      workspaceId: "workspace-case-download",
    };
    context.caseEvidenceAttachmentService = {
      createDownload: async () => ({
        attachment,
        target: {
          expiresAt: "2026-08-09T00:06:00.000Z",
          headers: {},
          method: "GET",
          url: `/v1/case-evidence/attachments/${attachment.id}/content?token=approved-token`,
        },
      }),
      maxFileSizeBytes: 25 * 1024 * 1024,
      openDownload: async (
        _workspaceId: string,
        _attachmentId: string,
        token: string,
      ) => {
        expect(token).toBe("approved-token");
        return {
          attachment,
          body: (async function* () {
            yield bytes;
          })(),
        };
      },
    } as unknown as AppContext["caseEvidenceAttachmentService"];
    const app = createServer({ context });
    apps.push(app);
    const headers = {
      "x-development-subject": "attachment-artist",
      "x-workspace-id": attachment.workspaceId,
    };

    const approved = await app.inject({
      headers,
      method: "POST",
      url: `/v1/case-evidence/attachments/${attachment.id}/download`,
    });
    const content = await app.inject({
      headers,
      method: "GET",
      url: approved.json<CreateCaseEvidenceAttachmentDownloadResponse>()
        .target.url,
    });

    expect(approved.statusCode).toBe(200);
    expect(approved.json()).not.toHaveProperty("objectKey");
    expect(content.statusCode).toBe(200);
    expect(content.rawPayload).toEqual(bytes);
    expect(content.headers).toMatchObject({
      "cache-control": "private, no-store",
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
    });
    expect(content.headers["content-disposition"]).toContain(
      "filename*=UTF-8''",
    );
  });

  it("creates, revises, approves, and lists case response drafts", async () => {
    const app = createServer();
    apps.push(app);
    const headers = {
      "x-development-subject": "response-artist",
      "x-workspace-id": "workspace-case-response",
    };
    const work = (
      await app.inject({
        body: { title: "대응 문서 API 작품" },
        headers,
        method: "POST",
        url: "/v1/works",
      })
    ).json<WorkResponse>();
    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const detection = (
      await app.inject({
        body: {
          matchType: "exact",
          provider: "response-api-provider",
          sourceUrl: "https://public.example.org/response",
          workId: work.id,
        },
        headers,
        method: "POST",
        url: "/v1/detections",
      })
    ).json<DetectionResponse>();
    await app.inject({
      body: { status: "suspected_infringement" },
      headers,
      method: "PATCH",
      url: `/v1/detections/${detection.id}/review`,
    });
    const rightsCase = (
      await app.inject({
        body: { detectionId: detection.id },
        headers,
        method: "POST",
        url: "/v1/cases",
      })
    ).json<RightsCaseResponse>();
    const created = await app.inject({
      body: {
        body: "저작물 삭제를 요청합니다.",
        channel: "email",
        recipientAddress: "rights@example.org",
        responseType: "takedown_request",
        subject: "저작물 삭제 요청",
      },
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/responses`,
    });
    const response = created.json<CaseResponseResponse>();
    const revised = await app.inject({
      body: {
        body: "저작물 사용 중단과 삭제 확인을 요청합니다.",
        channel: "email",
        recipientAddress: "rights@example.org",
        recipientName: "Rights Team",
        subject: "저작물 사용 중단 및 삭제 요청",
      },
      headers,
      method: "PATCH",
      url: `/v1/case-responses/${response.id}`,
    });
    const approved = await app.inject({
      headers: {
        ...headers,
        "x-development-subject": "response-owner",
      },
      method: "POST",
      url: `/v1/case-responses/${response.id}/approve`,
    });
    const fetched = await app.inject({
      headers,
      method: "GET",
      url: `/v1/case-responses/${response.id}`,
    });
    const listed = await app.inject({
      headers,
      method: "GET",
      url: `/v1/cases/${rightsCase.id}/responses`,
    });

    expect(created.statusCode).toBe(201);
    expect(revised.json()).toMatchObject({
      currentRevisionNumber: 2,
      status: "draft",
      revisions: [
        expect.objectContaining({ revisionNumber: 1 }),
        expect.objectContaining({
          createdBySubject: "response-artist",
          revisionNumber: 2,
        }),
      ],
    });
    expect(approved.json()).toMatchObject({
      approvedBySubject: "response-owner",
      approvedRevisionNumber: 2,
      status: "approved",
    });
    expect(fetched.json()).toEqual(approved.json());
    expect(listed.json()).toMatchObject({
      items: [expect.objectContaining({ id: response.id })],
      nextCursor: null,
    });
  });

  it("sends an approved response and records delivery and inbound ledgers", async () => {
    const sentBodies: string[] = [];
    const deliveryWebhookSecret = "api-case-response-webhook-secret-123456";
    const context = createAppContext({
      caseResponseDeliveryProvider: {
        providerId: "api-test-mail",
        send: async (input) => {
          sentBodies.push(input.approvedRevision.body);
          return {
            providerMessageId: `api-message-${sentBodies.length}`,
            submittedAt: new Date().toISOString(),
          };
        },
      },
      caseResponseDeliveryWebhookVerifier:
        new HmacCaseResponseDeliveryWebhookVerifier(
          "api-test-mail",
          deliveryWebhookSecret,
        ),
    });
    const app = createServer({ context });
    apps.push(app);
    const headers = {
      "x-development-subject": "delivery-artist",
      "x-workspace-id": "workspace-case-delivery",
    };
    const work = (
      await app.inject({
        body: { title: "대응 발송 API 작품" },
        headers,
        method: "POST",
        url: "/v1/works",
      })
    ).json<WorkResponse>();
    await app.inject({
      body: { status: "active" },
      headers,
      method: "PATCH",
      url: `/v1/works/${work.id}/status`,
    });
    const detection = (
      await app.inject({
        body: {
          matchType: "exact",
          provider: "delivery-api-provider",
          sourceUrl: "https://public.example.org/delivery-response",
          workId: work.id,
        },
        headers,
        method: "POST",
        url: "/v1/detections",
      })
    ).json<DetectionResponse>();
    await app.inject({
      body: { status: "suspected_infringement" },
      headers,
      method: "PATCH",
      url: `/v1/detections/${detection.id}/review`,
    });
    const rightsCase = (
      await app.inject({
        body: { detectionId: detection.id },
        headers,
        method: "POST",
        url: "/v1/cases",
      })
    ).json<RightsCaseResponse>();
    for (const status of ["reviewing", "contact_prepared"] as const) {
      await app.inject({
        body: { status },
        headers,
        method: "PATCH",
        url: `/v1/cases/${rightsCase.id}/status`,
      });
    }
    const response = (
      await app.inject({
        body: {
          body: "승인된 원문을 그대로 발송합니다.",
          channel: "email",
          recipientAddress: "rights@example.org",
          responseType: "takedown_request",
          subject: "저작물 삭제 요청",
        },
        headers,
        method: "POST",
        url: `/v1/cases/${rightsCase.id}/responses`,
      })
    ).json<CaseResponseResponse>();
    const approved = (
      await app.inject({
        headers,
        method: "POST",
        url: `/v1/case-responses/${response.id}/approve`,
      })
    ).json<CaseResponseResponse>();
    const sent = await app.inject({
      headers: { ...headers, "idempotency-key": "api-delivery-1" },
      method: "POST",
      url: `/v1/case-responses/${response.id}/deliveries`,
    });
    const delivery = sent.json<CaseResponseDeliveryResponse>();
    const repeated = await app.inject({
      headers: { ...headers, "idempotency-key": "api-delivery-1" },
      method: "POST",
      url: `/v1/case-responses/${response.id}/deliveries`,
    });
    const outcomeAt = new Date(Date.now() + 1_000).toISOString();
    const webhookBody = {
      deliveryId: delivery.id,
      eventId: "api-provider-event-1",
      occurredAt: outcomeAt,
      providerMessageId: delivery.providerMessageId!,
      status: "delivered" as const,
      workspaceId: headers["x-workspace-id"],
    };
    const webhookTimestamp = String(Math.floor(Date.now() / 1_000));
    const webhookSignature = createHmac("sha256", deliveryWebhookSecret)
      .update(`${webhookTimestamp}.${canonicalCaseResponseDeliveryWebhookJson(webhookBody)}`)
      .digest("hex");
    const delivered = await app.inject({
      body: webhookBody,
      headers: {
        "x-case-response-sha256": `sha256=${webhookSignature}`,
        "x-case-response-timestamp": webhookTimestamp,
      },
      method: "POST",
      url: "/v1/webhooks/case-response-deliveries/api-test-mail",
    });
    const inbound = await app.inject({
      body: {
        body: "요청하신 게시물을 삭제했습니다.",
        channel: "email",
        idempotencyKey: "api-inbound-1",
        receivedAt: new Date(Date.now() + 2_000).toISOString(),
        senderAddress: "rights@example.org",
        subject: "Re: 저작물 삭제 요청",
      },
      headers,
      method: "POST",
      url: `/v1/case-response-deliveries/${delivery.id}/inbound-responses`,
    });
    const inboundItem = inbound.json<CaseResponseInboundResponse>();
    const rawInboundEmail = [
      "From: Rights Team <rights@example.org>",
      "Subject: Re: provider reply",
      'Content-Type: multipart/mixed; boundary="api-inbound"',
      "",
      "--api-inbound",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "공급자 webhook 회신입니다.",
      "--api-inbound",
      'Content-Type: application/pdf; name="provider-result.pdf"',
      'Content-Disposition: attachment; filename="provider-result.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64"),
      "--api-inbound--",
      "",
    ].join("\r\n");
    const inboundWebhookBody = {
      deliveryId: delivery.id,
      eventId: "api-inbound-provider-event-1",
      occurredAt: new Date(Date.now() + 3_000).toISOString(),
      providerMessageId: delivery.providerMessageId!,
      rawMessageBase64: Buffer.from(rawInboundEmail).toString("base64"),
      workspaceId: headers["x-workspace-id"],
    };
    const inboundWebhookSignature = createHmac(
      "sha256",
      deliveryWebhookSecret,
    )
      .update(
        `${webhookTimestamp}.${canonicalCaseResponseDeliveryWebhookJson(inboundWebhookBody)}`,
      )
      .digest("hex");
    const providerInbound = await app.inject({
      body: inboundWebhookBody,
      headers: {
        "x-case-response-sha256": `sha256=${inboundWebhookSignature}`,
        "x-case-response-timestamp": webhookTimestamp,
      },
      method: "POST",
      url: "/v1/webhooks/case-response-inbound/api-test-mail",
    });
    const repeatedProviderInbound = await app.inject({
      body: inboundWebhookBody,
      headers: {
        "x-case-response-sha256": `sha256=${inboundWebhookSignature}`,
        "x-case-response-timestamp": webhookTimestamp,
      },
      method: "POST",
      url: "/v1/webhooks/case-response-inbound/api-test-mail",
    });
    const conflictingInboundWebhookBody = {
      ...inboundWebhookBody,
      rawMessageBase64: Buffer.from(
        rawInboundEmail.replace(
          "공급자 webhook 회신입니다.",
          "변조된 공급자 webhook 회신입니다.",
        ),
      ).toString("base64"),
    };
    const conflictingInboundWebhookSignature = createHmac(
      "sha256",
      deliveryWebhookSecret,
    )
      .update(
        `${webhookTimestamp}.${canonicalCaseResponseDeliveryWebhookJson(conflictingInboundWebhookBody)}`,
      )
      .digest("hex");
    const conflictingProviderInbound = await app.inject({
      body: conflictingInboundWebhookBody,
      headers: {
        "x-case-response-sha256": `sha256=${conflictingInboundWebhookSignature}`,
        "x-case-response-timestamp": webhookTimestamp,
      },
      method: "POST",
      url: "/v1/webhooks/case-response-inbound/api-test-mail",
    });
    const providerInboundItem =
      providerInbound.json<CaseResponseInboundWebhookResponse>();
    const listedDeliveries = await app.inject({
      headers,
      method: "GET",
      url: `/v1/case-responses/${response.id}/deliveries`,
    });
    const listedInbound = await app.inject({
      headers,
      method: "GET",
      url: `/v1/case-response-deliveries/${delivery.id}/inbound-responses`,
    });
    const evidence = await app.inject({
      headers,
      method: "POST",
      url: `/v1/cases/${rightsCase.id}/evidence-packages`,
    });
    const evidencePackage = evidence.json<EvidencePackageResponse>();
    const evidenceArchive = await app.inject({
      headers,
      method: "GET",
      url: `/v1/evidence-packages/${evidencePackage.id}/archive.zip`,
    });

    expect(sent.statusCode).toBe(201);
    expect(delivery).toMatchObject({
      approvedRevision: approved.revisions[0],
      provider: "api-test-mail",
      status: "submitted",
    });
    expect(repeated.json()).toEqual(delivery);
    expect(sentBodies).toEqual(["승인된 원문을 그대로 발송합니다."]);
    expect(delivered.json()).toMatchObject({ status: "delivered" });
    expect(inbound.statusCode).toBe(201);
    expect(inboundItem).toMatchObject({
      attachmentIds: [],
      body: "요청하신 게시물을 삭제했습니다.",
      recordedBySubject: "delivery-artist",
      source: "user_recorded",
    });
    expect(providerInbound.statusCode).toBe(200);
    expect(providerInboundItem).toMatchObject({
      attachments: [
        {
          inboundResponseId: expect.any(String),
          origin: "provider_inbound",
          status: "quarantined",
        },
      ],
      duplicate: false,
      inboundResponse: {
        attachmentIds: [expect.any(String)],
        body: "공급자 webhook 회신입니다.",
        providerProof: {
          eventId: inboundWebhookBody.eventId,
          originalMessageSha256: createHash("sha256")
            .update(rawInboundEmail)
            .digest("hex"),
          payloadSha256: createHash("sha256")
            .update(canonicalCaseResponseDeliveryWebhookJson(inboundWebhookBody))
            .digest("hex"),
          provider: "api-test-mail",
        },
        source: "provider_webhook",
      },
    });
    expect(repeatedProviderInbound.json()).toMatchObject({
      attachments: [
        expect.objectContaining({ id: providerInboundItem.attachments[0]!.id }),
      ],
      duplicate: true,
      inboundResponse: { id: providerInboundItem.inboundResponse.id },
    });
    expect(conflictingProviderInbound.statusCode).toBe(409);
    expect(listedDeliveries.json()).toMatchObject({
      items: [expect.objectContaining({ id: delivery.id, status: "delivered" })],
      nextCursor: null,
    });
    expect(listedInbound.json()).toMatchObject({
      items: [
        inboundItem,
        expect.objectContaining({ id: providerInboundItem.inboundResponse.id }),
      ],
      nextCursor: null,
    });
    expect(evidencePackage.manifest.deliveries).toEqual([
      expect.objectContaining({ id: delivery.id, status: "delivered" }),
    ]);
    expect(evidencePackage.manifest.inboundResponses).toEqual([
      expect.objectContaining({ id: inboundItem.id }),
      expect.objectContaining({
        id: providerInboundItem.inboundResponse.id,
        providerProof: expect.objectContaining({
          originalMessageSha256:
            providerInboundItem.inboundResponse.providerProof!
              .originalMessageSha256,
        }),
      }),
    ]);
    expect(evidencePackage.manifest.recordOrigins.inboundResponses).toBe(
      "mixed_sources",
    );
    expect(evidenceArchive.statusCode).toBe(200);
    expect(evidenceArchive.rawPayload.toString("latin1")).toContain(
      "originals/case-response-inbound/",
    );
    expect(evidenceArchive.rawPayload.includes(Buffer.from(rawInboundEmail))).toBe(
      true,
    );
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
