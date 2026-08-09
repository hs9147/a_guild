import { createHash } from "node:crypto";

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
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
  InMemoryWorkRepository,
  PublicHttpWebCaptureProvider,
  S3CaseCaptureObjectStore,
} from "../src/index.js";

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
    const service = new CaseCaptureService(
      cases,
      captures,
      dependencies,
      { browserScreenshotProvider: browserProvider, objectStore, provider },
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
});
