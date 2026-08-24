import { createHash } from "node:crypto";

import {
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  CaseCaptureService,
  CaseService,
  MonitoringService,
  WebCaptureFailure,
  WorkService,
} from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import {
  assertPublicCaptureAddress,
  BrowserScreenshotWebCaptureProvider,
  InMemoryCaseCaptureObjectStore,
  InMemoryCaseCaptureRepository,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryVaultObjectStore,
  InMemoryWorkRepository,
  HttpApprovedLivePageCaptureProvider,
  PublicHttpWebCaptureProvider,
  S3CaseCaptureObjectStore,
} from "../src/index.js";

const LIVE_DOM = new TextEncoder().encode("<!doctype html><html><body>evidence</body></html>");
const LIVE_PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n");

function liveArtifacts() {
  return [
    { bytes: LIVE_DOM, contentType: "text/html", kind: "dom" as const },
    { bytes: LIVE_PDF, contentType: "application/pdf", kind: "pdf" as const },
    {
      bytes: new TextEncoder().encode('{"headers":{"content-type":["text/html"]}}\n'),
      contentType: "application/json",
      kind: "response_headers" as const,
    },
  ];
}

function liveResponseBody(
  png: Uint8Array,
  finalUrl = "https://protected.example.org/account",
): string {
  return JSON.stringify({
    browserRenderer: "live-service-test-v1",
    domBase64: Buffer.from(LIVE_DOM).toString("base64"),
    finalUrl,
    httpStatus: 200,
    pdfBase64: Buffer.from(LIVE_PDF).toString("base64"),
    responseHeaders: {
      "content-type": ["text/html; charset=utf-8"],
      "set-cookie": ["sid=must-not-be-stored"],
    },
    screenshotBase64: Buffer.from(png).toString("base64"),
    screenshotHeight: 900,
    screenshotWidth: 1440,
  });
}

describe("case URL capture", () => {
  it("stores immutable versioned snapshots and records expected failures", async () => {
    let now = new Date("2026-08-01T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `capture-test-${++sequence}` },
    };
    const works = new InMemoryWorkRepository();
    const detections = new InMemoryDetectionRepository();
    const cases = new InMemoryCaseRepository();
    const captures = new InMemoryCaseCaptureRepository();
    const objectStore = new InMemoryCaseCaptureObjectStore();
    const downloadStore = new InMemoryVaultObjectStore({
      downloadUrlPrefix: "/v1/case-captures",
    });
    const workService = new WorkService(works, dependencies);
    const monitoring = new MonitoringService(
      works,
      detections,
      dependencies,
    );
    const caseService = new CaseService(
      works,
      detections,
      cases,
      dependencies,
    );
    const bytes = new TextEncoder().encode("<html>captured</html>");
    const provider = {
      capture: vi.fn(async (sourceUrl: string) => {
        if (sourceUrl.includes("failure.example.org")) {
          throw new WebCaptureFailure(
            "http_status",
            "캡처 대상이 HTTP 503 상태를 반환했습니다.",
          );
        }

        return {
          bytes,
          contentType: "text/html",
          finalUrl: sourceUrl,
          httpStatus: 200,
        };
      }),
    };
    const browserBytes = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    const browserProvider = {
      capture: vi.fn(async (sourceUrl: string) => ({
        browserRenderer: "playwright-chromium-test-v1",
        bytes: browserBytes,
        contentType: "image/png",
        finalUrl: sourceUrl,
        httpStatus: 200,
        screenshotHeight: 900,
        screenshotWidth: 1440,
      })),
    };
    const liveProvider = {
      capture: vi.fn(async ({ sourceUrl }: { sourceUrl: string }) => ({
        artifacts: liveArtifacts(),
        browserRenderer: "isolated-live-capture-test-v1",
        bytes: browserBytes,
        contentType: "image/png",
        finalUrl: sourceUrl,
        httpStatus: 200,
        screenshotHeight: 1000,
        screenshotWidth: 1440,
      })),
    };
    const service = new CaseCaptureService(
      cases,
      captures,
      dependencies,
      {
        approvedLivePageProvider: liveProvider,
        browserScreenshotProvider: browserProvider,
        objectStore,
        provider,
      },
      { downloadTtlMs: 60_000, objects: downloadStore },
      {
        liveCaptureSecretReferencePrefix:
          "aws-secrets-manager:artist-guild/capture-sessions/",
      },
    );
    const work = await workService.create({
      title: "캡처 검증 작품",
      workspaceId: "workspace-capture",
    });
    await workService.changeStatus(
      "workspace-capture",
      work.id,
      "active",
    );
    const detection = await monitoring.record({
      matchType: "exact",
      provider: "capture-test-provider",
      sourceUrl: "https://public.example.org/copied#fragment",
      workId: work.id,
      workspaceId: "workspace-capture",
    });
    await monitoring.review(
      "workspace-capture",
      detection.id,
      "suspected_infringement",
    );
    const rightsCase = await caseService.createFromDetection(
      "workspace-capture",
      detection.id,
    );

    const first = await service.request(
      "workspace-capture",
      rightsCase.id,
      "artist-1",
    );
    const second = await service.request(
      "workspace-capture",
      rightsCase.id,
      "artist-1",
    );
    now = new Date("2026-08-01T00:01:00.000Z");
    const completed = await service.execute(
      "workspace-capture",
      first.id,
    );
    const repeated = await service.execute(
      "workspace-capture",
      first.id,
    );
    const stored = await captures.findById(
      "workspace-capture",
      first.id,
    );

    expect(first).toMatchObject({
      sourceUrl: "https://public.example.org/copied",
      status: "requested",
      versionNumber: 1,
    });
    expect(second.versionNumber).toBe(2);
    expect(completed).toMatchObject({
      capturedAt: "2026-08-01T00:01:00.000Z",
      contentType: "text/html",
      httpStatus: 200,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      sizeBytes: bytes.byteLength,
      status: "captured",
    });
    expect(completed).not.toHaveProperty("objectKey");
    expect(repeated).toEqual(completed);
    expect(provider.capture).toHaveBeenCalledTimes(1);
    expect(stored?.objectKey).toMatch(/^case-captures\//u);
    expect(objectStore.read(stored!.objectKey!)).toEqual(bytes);
    await downloadStore.putObject!({
      body: bytes,
      contentType: completed.contentType!,
      objectKey: stored!.objectKey!,
    });
    const download = await service.createDownload(
      "workspace-capture",
      first.id,
      "artist-1",
    );
    const token = new URL(download.target.url, "http://localhost").searchParams.get("token");
    const opened = await service.openDownload(
      "workspace-capture",
      first.id,
      token!,
    );
    const openedBytes: Uint8Array[] = [];
    for await (const chunk of opened.body) openedBytes.push(chunk);
    expect(Buffer.concat(openedBytes)).toEqual(Buffer.from(bytes));
    expect(download).toMatchObject({
      capture: { id: first.id, status: "captured" },
      target: {
        expiresAt: "2026-08-01T00:02:00.000Z",
        method: "GET",
      },
    });
    expect(captures.recordedEvents).toEqual([
      expect.objectContaining({
        aggregateId: first.id,
        payload: expect.objectContaining({
          requestedBySubjectHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
        }),
        type: "case.capture.downloaded",
      }),
    ]);
    await downloadStore.putObject!({
      body: new TextEncoder().encode("tampered capture"),
      contentType: completed.contentType!,
      objectKey: stored!.objectKey!,
    });
    await expect(service.createDownload(
      "workspace-capture",
      first.id,
      "artist-1",
    )).rejects.toThrow(/무결성/u);

    const browserRequest = await service.request(
      "workspace-capture",
      rightsCase.id,
      "artist-1",
      undefined,
      "browser_screenshot",
    );
    now = new Date("2026-08-01T00:01:30.000Z");
    const browserCapture = await service.execute(
      "workspace-capture",
      browserRequest.id,
    );
    expect(browserRequest).toMatchObject({
      captureType: "browser_screenshot",
      versionNumber: 3,
    });
    expect(browserCapture).toMatchObject({
      browserRenderer: "playwright-chromium-test-v1",
      captureType: "browser_screenshot",
      contentType: "image/png",
      screenshotHeight: 900,
      screenshotWidth: 1440,
      status: "captured",
    });
    expect(browserProvider.capture).toHaveBeenCalledOnce();

    const liveRequest = await service.requestAuthenticated(
      "workspace-capture",
      rightsCase.id,
      "workspace-admin",
      {
        approvalExpiresAt: "2026-08-01T00:10:00.000Z",
        approvalReason: "권리 침해 증거 화면을 수집하도록 명시 승인합니다.",
        riskAcknowledged: true,
        sessionSecretReference:
          "aws-secrets-manager:artist-guild/capture-sessions/session-1",
        sourceUrl: "https://public.example.org/copied",
      },
    );
    expect(liveRequest).toMatchObject({
      approvalExpiresAt: "2026-08-01T00:10:00.000Z",
      approvedBySubject: "workspace-admin",
      captureType: "authenticated_browser_screenshot",
      status: "requested",
    });
    expect(liveRequest).not.toHaveProperty("sessionSecretReference");
    now = new Date("2026-08-01T00:01:45.000Z");
    const liveCapture = await service.execute(
      "workspace-capture",
      liveRequest.id,
    );
    expect(liveCapture).toMatchObject({
      approvalConsumedAt: "2026-08-01T00:01:45.000Z",
      browserRenderer: "isolated-live-capture-test-v1",
      captureType: "authenticated_browser_screenshot",
      status: "captured",
    });
    expect(liveCapture.artifacts?.map((artifact) => artifact.kind)).toEqual([
      "dom",
      "pdf",
      "response_headers",
      "screenshot",
    ]);
    expect(liveCapture).not.toHaveProperty("sessionSecretReference");
    expect(
      await captures.findById("workspace-capture", liveRequest.id),
    ).not.toHaveProperty("sessionSecretReference");
    expect(liveProvider.capture).toHaveBeenCalledWith({
      sessionSecretReference:
        "aws-secrets-manager:artist-guild/capture-sessions/session-1",
      sourceUrl: "https://public.example.org/copied",
    });

    const failedRequest = await service.request(
      "workspace-capture",
      rightsCase.id,
      "artist-1",
      "https://failure.example.org/page",
    );
    now = new Date("2026-08-01T00:02:00.000Z");
    const failed = await service.execute(
      "workspace-capture",
      failedRequest.id,
    );
    const retriedAsNewVersion = await service.request(
      "workspace-capture",
      rightsCase.id,
      "artist-1",
      "https://failure.example.org/page",
    );

    expect(failed).toMatchObject({
      completedAt: "2026-08-01T00:02:00.000Z",
      errorCode: "http_status",
      status: "failed",
      versionNumber: 1,
    });
    expect(retriedAsNewVersion.versionNumber).toBe(2);
    await expect(service.createDownload(
      "workspace-capture",
      failed.id,
      "artist-1",
    )).rejects.toThrow(/완료된 사건 캡처/u);
  });

  it("blocks local, private, documentation, and IPv4-mapped addresses", async () => {
    for (const [address, family] of [
      ["127.0.0.1", 4],
      ["10.1.2.3", 4],
      ["169.254.169.254", 4],
      ["192.0.2.10", 4],
      ["::1", 6],
      ["::ffff:127.0.0.1", 6],
      ["fc00::1", 6],
    ] as const) {
      expect(() => assertPublicCaptureAddress(address, family)).toThrow(
        WebCaptureFailure,
      );
    }

    expect(() => assertPublicCaptureAddress("8.8.8.8", 4)).not.toThrow();
    expect(() =>
      assertPublicCaptureAddress("2606:4700:4700::1111", 6),
    ).not.toThrow();

    const provider = new PublicHttpWebCaptureProvider({
      resolver: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    await expect(provider.capture("https://public.example.org/")).rejects.toMatchObject({
      code: "blocked_address",
    });
    await expect(provider.capture("http://localhost/")).rejects.toMatchObject({
      code: "blocked_host",
    });
  });

  it("stores capture bytes with checksum, encryption, and private metadata", async () => {
    const bytes = new TextEncoder().encode("captured response");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    let command: PutObjectCommand | undefined;
    const client = {
      send: async (candidate: PutObjectCommand) => {
        command = candidate;
        return {
          ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
        };
      },
    } as unknown as S3Client;
    const store = new S3CaseCaptureObjectStore("capture-vault", {
      client,
      expectedBucketOwner: "123456789012",
      kmsKeyId: "capture-kms-key",
    });

    const objectKey = await store.store({
      bytes,
      captureId: "capture-1",
      caseId: "case-1",
      captureType: "http_snapshot",
      contentType: "text/html",
      sha256,
      workspaceId: "workspace-1",
    });

    expect(objectKey).toBe(
      `case-captures/workspace-1/case-1/capture-1/${sha256}.snapshot`,
    );
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command?.input).toMatchObject({
      Bucket: "capture-vault",
      ChecksumAlgorithm: "SHA256",
      ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
      ContentLength: bytes.byteLength,
      ContentType: "text/html",
      ExpectedBucketOwner: "123456789012",
      Key: objectKey,
      Metadata: {
        "capture-id": "capture-1",
        "capture-type": "http_snapshot",
        "case-id": "case-1",
        "content-sha256": sha256,
        "workspace-id": "workspace-1",
      },
      SSEKMSKeyId: "capture-kms-key",
      ServerSideEncryption: "aws:kms",
    });

    const artifactKey = await store.store({
      artifactKind: "dom",
      bytes,
      captureId: "capture-1",
      caseId: "case-1",
      captureType: "authenticated_browser_screenshot",
      contentType: "text/html",
      sha256,
      workspaceId: "workspace-1",
    });
    expect(artifactKey).toBe(
      `case-captures/workspace-1/case-1/capture-1/dom-${sha256}.html`,
    );
    expect(command?.input.Metadata).toMatchObject({
      "artifact-kind": "dom",
      "capture-id": "capture-1",
    });
  });

  it("lists paginated case-capture cleanup candidates under the private prefix", async () => {
    let command: ListObjectsV2Command | undefined;
    const client = {
      send: async (candidate: ListObjectsV2Command) => {
        command = candidate;
        return {
          Contents: [
            {
              Key: "case-captures/workspace-1/case-1/capture-1/snapshot-a.snapshot",
              LastModified: new Date("2026-08-18T00:00:00.000Z"),
              Size: 42,
            },
          ],
          NextContinuationToken: "opaque-page-2",
        };
      },
    } as unknown as S3Client;
    const store = new S3CaseCaptureObjectStore("capture-vault", {
      client,
      expectedBucketOwner: "123456789012",
    });

    await expect(store.listCandidates({
      cursor: "opaque-page-1",
      limit: 250,
    })).resolves.toEqual({
      items: [{
        lastModifiedAt: "2026-08-18T00:00:00.000Z",
        objectKey:
          "case-captures/workspace-1/case-1/capture-1/snapshot-a.snapshot",
        sizeBytes: 42,
      }],
      nextCursor: "opaque-page-2",
    });
    expect(command).toBeInstanceOf(ListObjectsV2Command);
    expect(command?.input).toEqual({
      Bucket: "capture-vault",
      ContinuationToken: "opaque-page-1",
      ExpectedBucketOwner: "123456789012",
      MaxKeys: 250,
      Prefix: "case-captures/",
    });
  });

  it("renders only a safely fetched HTML snapshot as a browser screenshot", async () => {
    const html = new TextEncoder().encode("<html><body>evidence</body></html>");
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    const snapshotProvider = {
      capture: vi.fn(async () => ({
        bytes: html,
        contentType: "text/html",
        finalUrl: "https://public.example.org/final",
        httpStatus: 200,
      })),
    };
    const renderer = {
      render: vi.fn(async () => ({
        browserRenderer: "playwright-chromium-test-v1",
        bytes: png,
        height: 1200,
        width: 1440,
      })),
    };
    const provider = new BrowserScreenshotWebCaptureProvider(
      snapshotProvider,
      renderer,
    );

    await expect(
      provider.capture("https://public.example.org/page"),
    ).resolves.toEqual({
      browserRenderer: "playwright-chromium-test-v1",
      bytes: png,
      contentType: "image/png",
      finalUrl: "https://public.example.org/final",
      httpStatus: 200,
      screenshotHeight: 1200,
      screenshotWidth: 1440,
    });
    expect(renderer.render).toHaveBeenCalledWith("text/html", html);

    snapshotProvider.capture.mockResolvedValueOnce({
      bytes: Uint8Array.from([1]),
      contentType: "application/pdf",
      finalUrl: "https://public.example.org/file.pdf",
      httpStatus: 200,
    });
    await expect(
      provider.capture("https://public.example.org/file.pdf"),
    ).rejects.toMatchObject({
      code: "browser_capture_unsupported_content_type",
    });
    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it("resolves session material only at execution and rejects cross-origin live results", async () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    const resolve = vi.fn(async () => '{"cookies":[{"name":"sid","value":"secret"}]}');
    const fetchMock = vi.fn(async () => new Response(liveResponseBody(png), {
      headers: {
        "content-type": "application/vnd.artist-guild.live-capture+json",
      },
      status: 200,
    }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const provider = new HttpApprovedLivePageCaptureProvider(
        "http://live-capture.internal/v1/capture",
        { resolve },
        { allowInsecureHttp: true },
      );
      await expect(provider.capture({
        sessionSecretReference: "aws-secrets-manager:capture/session-1",
        sourceUrl: "https://protected.example.org/account",
      })).resolves.toMatchObject({
        artifacts: [
          expect.objectContaining({ contentType: "text/html", kind: "dom" }),
          expect.objectContaining({ contentType: "application/pdf", kind: "pdf" }),
          expect.objectContaining({ contentType: "application/json", kind: "response_headers" }),
        ],
        browserRenderer: "live-service-test-v1",
        bytes: png,
        contentType: "image/png",
        finalUrl: "https://protected.example.org/account",
      });
      expect(resolve).toHaveBeenCalledWith(
        "aws-secrets-manager:capture/session-1",
      );
      expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({
        approvedOrigin: "https://protected.example.org",
        sessionMaterial: '{"cookies":[{"name":"sid","value":"secret"}]}',
        sourceUrl: "https://protected.example.org/account",
      });
      const capturedResult = await provider.capture({
        sessionSecretReference: "aws-secrets-manager:capture/session-1",
        sourceUrl: "https://protected.example.org/account",
      });
      const headerArtifact = capturedResult.artifacts?.find(
        (artifact) => artifact.kind === "response_headers",
      );
      expect(new TextDecoder().decode(headerArtifact!.bytes)).toContain(
        '"redactedHeaderNames":["set-cookie"]',
      );
      expect(new TextDecoder().decode(headerArtifact!.bytes)).not.toContain(
        "must-not-be-stored",
      );

      fetchMock.mockResolvedValueOnce(new Response(
        liveResponseBody(png, "https://attacker.example.net/redirect"),
        {
        headers: {
          "content-type": "application/vnd.artist-guild.live-capture+json",
        },
        status: 200,
      }));
      await expect(provider.capture({
        sessionSecretReference: "aws-secrets-manager:capture/session-1",
        sourceUrl: "https://protected.example.org/account",
      })).rejects.toMatchObject({ code: "live_capture_origin_changed" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects an incomplete live-page evidence bundle", async () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
    ]);
    const payload = JSON.parse(liveResponseBody(png)) as Record<string, unknown>;
    delete payload.pdfBase64;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify(payload),
      {
        headers: {
          "content-type": "application/vnd.artist-guild.live-capture+json",
        },
        status: 200,
      },
    )));
    try {
      const provider = new HttpApprovedLivePageCaptureProvider(
        "http://live-capture.internal/v1/capture",
        { resolve: async () => "{}" },
        { allowInsecureHttp: true },
      );
      await expect(provider.capture({
        sessionSecretReference: "aws-secrets-manager:capture/session-incomplete",
        sourceUrl: "https://protected.example.org/account",
      })).rejects.toMatchObject({ code: "live_capture_invalid_response" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
