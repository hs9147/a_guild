import { createHash, createHmac } from "node:crypto";

import type {
  CaseCaptureResponse,
  CaseResponseResponse,
  CaseResponseDeliveryResponse,
  CaseResponseInboundResponse,
  CreateLicenseAcceptanceSessionResponse,
  CreateCaseEvidenceAttachmentResponse,
  CreateCaseEvidenceAttachmentDownloadResponse,
  CreateVaultUploadResponse,
  DetectionResponse,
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
  WorkResponse,
  WorkspaceDeletionRequestResponse,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import {
  InMemoryMonitoringRunQueryRepository,
  InMemoryMonitoringProviderBillingRepository,
  InMemoryMonitoringProviderCallRepository,
  InMemoryNotificationRepository,
  HmacLicenseSignatureWebhookVerifier,
  canonicalLicenseSignatureWebhookJson,
} from "@artist-guild/infrastructure";
import { Notification } from "@artist-guild/domain";
import { afterEach, describe, expect, it } from "vitest";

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

  it("creates an external signature envelope and accepts a signed completion webhook", async () => {
    const providerId = "signature-provider-test";
    const webhookSecret = "test-license-signature-webhook-secret-123456";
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
    const webhookBody = {
      completedDocumentSha256: "a".repeat(64),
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
          completedDocumentSha256: "a".repeat(64),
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

    expect(created.statusCode).toBe(201);
    expect(work).toMatchObject({
      authoredAt: "2026-07-01T00:00:00.000Z",
      createdBySubject: "artist-provenance",
      currentRevisionNumber: 1,
      firstPublishedAt: "2026-07-10T00:00:00.000Z",
      publicationUrls: ["https://portfolio.example/spring"],
      status: "draft",
      title: "봄의 초상",
      workspaceId: "workspace-a",
    });
    expect(revised.json()).toMatchObject({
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
  });

  it("schedules, cancels, and completes owner-confirmed workspace deletion", async () => {
    const context = createAppContext({
      workspaceDeletionOptions: { gracePeriodMs: 0 },
    });
    const app = createServer({ context });
    apps.push(app);
    const authHeaders = { "x-development-subject": "deletion-owner" };
    const createdWorkspace = await app.inject({
      body: { name: "삭제 검증 작업공간" },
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
    const context = createAppContext({
      evidencePdfRenderer: {
        render: async () => pdfBytes,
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

    expect(createdEvidence.statusCode).toBe(201);
    expect(evidence).toMatchObject({
      caseId: rightsCase.id,
      createdBySubject: "evidence-artist",
      integrity: {
        algorithm: "hmac-sha256",
        manifestSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
        signature: expect.stringMatching(/^[a-f0-9]{64}$/u),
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
    expect(pdfDownload.statusCode).toBe(200);
    expect(pdfDownload.headers["content-type"]).toContain(
      "application/pdf",
    );
    expect(pdfDownload.rawPayload).toEqual(Buffer.from(pdfBytes));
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
    const delivered = await app.inject({
      body: {
        occurredAt: outcomeAt,
        providerEventId: "api-provider-event-1",
        status: "delivered",
      },
      headers,
      method: "POST",
      url: `/v1/case-response-deliveries/${delivery.id}/status`,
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
      body: "요청하신 게시물을 삭제했습니다.",
      recordedBySubject: "delivery-artist",
    });
    expect(listedDeliveries.json()).toMatchObject({
      items: [expect.objectContaining({ id: delivery.id, status: "delivered" })],
      nextCursor: null,
    });
    expect(listedInbound.json()).toEqual({
      items: [inboundItem],
      nextCursor: null,
    });
    expect(evidencePackage.manifest.deliveries).toEqual([
      expect.objectContaining({ id: delivery.id, status: "delivered" }),
    ]);
    expect(evidencePackage.manifest.inboundResponses).toEqual([
      expect.objectContaining({ id: inboundItem.id }),
    ]);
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
