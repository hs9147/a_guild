import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  createPublicKey,
  generateKeyPairSync,
  sign as signPayload,
  verify as verifySignature,
} from "node:crypto";

import type {
  EvidenceManifest,
  EvidencePackageResponse,
} from "@artist-guild/contracts";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { canonicalizeEvidenceManifest } from "@artist-guild/domain";

import {
  AwsKmsEd25519EvidenceManifestIntegrity,
  type AwsKmsEd25519Operations,
  Ed25519EvidenceManifestIntegrity,
  EvidenceManifestIntegrityKeyRing,
  HmacEvidenceManifestIntegrity,
  InMemoryCryptographicOperations,
  PdfLibEvidenceRenderer,
} from "../src/index.js";

const fontPath = await firstAvailable([
  "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
  "/usr/share/fonts/truetype/noto/NotoSansKR-Regular.ttf",
  "/usr/share/fonts/opentype/noto/NotoSansCJKkr-Regular.otf",
]);

describe("evidence package infrastructure", () => {
  it("seals large manifests with a KMS-held Ed25519 key and a domain-separated digest", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const legacyKeyPair = generateKeyPairSync("ed25519");
    const signedMessages: Uint8Array[] = [];
    const operations: AwsKmsEd25519Operations = {
      async getPublicKey() {
        return {
          keySpec: "ECC_NIST_EDWARDS25519",
          keyUsage: "SIGN_VERIFY",
          publicKey: publicKey.export({ format: "der", type: "spki" }),
          signingAlgorithms: ["ED25519_SHA_512"],
        };
      },
      async sign(_keyId, message) {
        signedMessages.push(Uint8Array.from(message));
        return {
          signature: signPayload(null, message, privateKey),
          signingAlgorithm: "ED25519_SHA_512",
        };
      },
    };
    const observed = new InMemoryCryptographicOperations({
      configured: { kms: true },
    });
    const integrity =
      await AwsKmsEd25519EvidenceManifestIntegrity.create(
        "arn:aws:kms:ap-northeast-2:123456789012:key/test",
        {
          keyId: "evidence-kms-v1",
          legacyDirectVerificationPublicKeys: {
            "legacy-direct-v1": legacyKeyPair.publicKey.export({
              format: "pem",
              type: "spki",
            }),
          },
          observer: observed,
          operations,
        },
      );
    const manifest = evidenceManifest();
    manifest.work.description = "긴 증거 설명".repeat(2_000);
    const sealed = await integrity.seal(manifest);
    const verificationKey = integrity.verificationKey(sealed.keyId);

    expect(canonicalizeEvidenceManifest(manifest).byteLength).toBeGreaterThan(
      4_096,
    );
    expect(signedMessages).toHaveLength(1);
    expect(signedMessages[0]!.byteLength).toBeLessThan(4_096);
    expect(new TextDecoder().decode(signedMessages[0])).toBe(
      `artist-guild:evidence-manifest:v1:sha256:${sealed.manifestSha256}`,
    );
    expect(sealed).toMatchObject({
      algorithm: "ed25519-sha256",
      keyId: "evidence-kms-v1",
      signature: expect.stringMatching(/^[A-Za-z0-9_-]{86}$/u),
    });
    expect(verificationKey).toMatchObject({
      algorithm: "ed25519-sha256",
      keyId: "evidence-kms-v1",
      publicKeyJwk: { crv: "Ed25519", kty: "OKP" },
    });
    expect(integrity.verify(manifest, sealed)).toBe(true);
    const legacySignature = signPayload(
      null,
      canonicalizeEvidenceManifest(manifest),
      legacyKeyPair.privateKey,
    ).toString("base64url");
    expect(
      integrity.verify(manifest, {
        algorithm: "ed25519",
        keyId: "legacy-direct-v1",
        manifestSha256: sealed.manifestSha256,
        signature: legacySignature,
      }),
    ).toBe(true);
    expect(integrity.verificationKey("legacy-direct-v1")).toMatchObject({
      algorithm: "ed25519",
    });
    const tampered = structuredClone(manifest);
    tampered.work.title = "변조됨";
    expect(integrity.verify(tampered, sealed)).toBe(false);
    expect(observed.status().services.kms.counts).toEqual({
      attempted: 2,
      failed: 0,
      succeeded: 2,
    });
  });

  it("rejects a KMS key that cannot produce standard Ed25519 RAW signatures", async () => {
    const { publicKey } = generateKeyPairSync("ed25519");
    await expect(
      AwsKmsEd25519EvidenceManifestIntegrity.create("wrong-kms-key", {
        operations: {
          async getPublicKey() {
            return {
              keySpec: "ECC_NIST_P256",
              keyUsage: "SIGN_VERIFY",
              publicKey: publicKey.export({ format: "der", type: "spki" }),
              signingAlgorithms: ["ECDSA_SHA_256"],
            };
          },
          async sign() {
            throw new Error("호출되면 안 됩니다.");
          },
        },
      }),
    ).rejects.toThrow(/ECC_NIST_EDWARDS25519/u);
  });

  it("seals manifests with Ed25519 and exposes an independently usable public JWK", async () => {
    const { privateKey } = generateKeyPairSync("ed25519");
    const integrity = new Ed25519EvidenceManifestIntegrity(
      privateKey.export({ format: "pem", type: "pkcs8" }),
      { keyId: "evidence-public-v1" },
    );
    const manifest = evidenceManifest();
    const sealed = await integrity.seal(manifest);
    const verificationKey = integrity.verificationKey(sealed.keyId);

    expect(sealed).toMatchObject({
      algorithm: "ed25519",
      keyId: "evidence-public-v1",
      signature: expect.stringMatching(/^[A-Za-z0-9_-]{86}$/u),
    });
    expect(verificationKey).toMatchObject({
      algorithm: "ed25519",
      keyId: "evidence-public-v1",
      publicKeyJwk: { crv: "Ed25519", kty: "OKP" },
    });
    const publicKey = createPublicKey({
      format: "jwk",
      key: verificationKey!.publicKeyJwk,
    });
    expect(
      verifySignature(
        null,
        canonicalizeEvidenceManifest(manifest),
        publicKey,
        Buffer.from(sealed.signature, "base64url"),
      ),
    ).toBe(true);

    const tampered = structuredClone(manifest);
    tampered.work.title = "변조됨";
    expect(integrity.verify(tampered, sealed)).toBe(false);
  });

  it("keeps legacy HMAC packages verifiable after Ed25519 becomes active", async () => {
    const hmac = new HmacEvidenceManifestIntegrity("h".repeat(32), {
      keyId: "legacy-hmac-v1",
    });
    const { privateKey } = generateKeyPairSync("ed25519");
    const ed25519 = new Ed25519EvidenceManifestIntegrity(
      privateKey.export({ format: "pem", type: "pkcs8" }),
      { keyId: "active-ed25519-v1" },
    );
    const keyRing = new EvidenceManifestIntegrityKeyRing(ed25519, [hmac]);
    const manifest = evidenceManifest();
    const legacy = await hmac.seal(manifest);
    const current = await keyRing.seal(manifest);

    expect(keyRing.verify(manifest, legacy)).toBe(true);
    expect(keyRing.verify(manifest, current)).toBe(true);
    expect(current.algorithm).toBe("ed25519");
    expect(keyRing.verificationKey("legacy-hmac-v1")).toBeNull();
    expect(keyRing.verificationKey("active-ed25519-v1")).not.toBeNull();
  });

  it("seals canonical manifests and detects any changed record", async () => {
    const integrity = new HmacEvidenceManifestIntegrity(
      "0123456789abcdef0123456789abcdef",
      { keyId: "test-key-v1" },
    );
    const manifest = evidenceManifest();
    const sealed = await integrity.seal(manifest);
    const reordered = {
      ...structuredClone(manifest),
      work: {
        ...structuredClone(manifest.work),
      },
    };
    const tampered = structuredClone(manifest);
    tampered.work.title = "변경된 작품";

    expect(sealed).toMatchObject({
      algorithm: "hmac-sha256",
      keyId: "test-key-v1",
      manifestSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
      signature: expect.stringMatching(/^[a-f0-9]{64}$/u),
    });
    expect(integrity.verify(reordered, sealed)).toBe(true);
    expect(integrity.verify(tampered, sealed)).toBe(false);
    expect(
      integrity.verify(manifest, { ...sealed, keyId: "old-key" }),
    ).toBe(false);
    const oldIntegrity = await new HmacEvidenceManifestIntegrity(
      "old-key-0123456789abcdef0123456789abcdef",
      { keyId: "old-key" },
    ).seal(manifest);
    const rotated = new HmacEvidenceManifestIntegrity(
      "new-key-0123456789abcdef0123456789abcdef",
      {
        keyId: "new-key",
        verificationKeys: {
          "old-key": "old-key-0123456789abcdef0123456789abcdef",
        },
      },
    );

    expect(rotated.verify(manifest, oldIntegrity)).toBe(true);
  });

  it("keeps signatures stable when JSON storage omits undefined object fields", async () => {
    const integrity = new HmacEvidenceManifestIntegrity("s".repeat(32));
    const manifest = evidenceManifest();
    manifest.work.description = undefined;

    const sealed = await integrity.seal(manifest);
    const stored = JSON.parse(JSON.stringify(manifest)) as EvidenceManifest;

    expect(integrity.verify(stored, sealed)).toBe(true);
  });

  it("does not let a verification key override the active key id", () => {
    expect(
      () =>
        new HmacEvidenceManifestIntegrity("a".repeat(32), {
          keyId: "active-v2",
          verificationKeys: { "active-v2": "b".repeat(32) },
        }),
    ).toThrow(/중복/u);
  });

  it.runIf(Boolean(fontPath))(
    "renders a multi-page, metadata-bearing PDF with an embedded Korean font",
    async () => {
      const manifest = evidenceManifest();
      manifest.case.timeline = Array.from({ length: 24 }, (_, index) => ({
        at: `2026-08-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
        id: `timeline-${index + 1}`,
        note: `사건 검토 기록 ${index + 1}`,
        toStatus: index === 0 ? "new" : "reviewing",
        type: index === 0 ? "created" : "status_changed",
        ...(index > 0 ? { fromStatus: "new" as const } : {}),
      }));
      const integrity = await new HmacEvidenceManifestIntegrity(
        "0123456789abcdef0123456789abcdef",
      ).seal(manifest);
      const evidencePackage: EvidencePackageResponse = {
        caseId: manifest.case.id,
        createdAt: manifest.generatedAt,
        createdBySubject: manifest.generatedBySubject,
        id: manifest.packageId,
        integrity,
        manifest,
        workId: manifest.work.id,
        workspaceId: manifest.workspaceId,
      };
      const bytes = await new PdfLibEvidenceRenderer({
        fontPath,
        rendererVersion: "evidence-pdf-test-v1",
      }).render(evidencePackage);
      const pdf = await PDFDocument.load(bytes);
      const qaOutput = process.env.EVIDENCE_PDF_QA_OUTPUT?.trim();

      if (qaOutput) {
        await mkdir(dirname(qaOutput), { recursive: true });
        await writeFile(qaOutput, bytes);
      }

      expect(new TextDecoder().decode(bytes.slice(0, 8))).toContain(
        "%PDF-",
      );
      expect(pdf.getPageCount()).toBeGreaterThan(1);
      expect(pdf.getTitle()).toBe(
        `Artist Guild Evidence Package ${manifest.packageId}`,
      );
      expect(pdf.getCreator()).toBe("evidence-pdf-test-v1");
    },
  );
});

function evidenceManifest(): EvidenceManifest {
  return {
    attachments: [
      {
        actualSizeBytes: 2048,
        caseId: "case-1",
        clientSha256: "b".repeat(64),
        contentType: "image/png",
        createdAt: "2026-08-01T00:02:00.000Z",
        createdBySubject: "artist-1",
        detectedContentType: "image/png",
        evidenceStoredAt: "2026-08-01T00:03:00.000Z",
        expectedSizeBytes: 2048,
        expiresAt: "2026-08-01T00:17:00.000Z",
        fileName: "사용자-제출-증거.png",
        formatValidationCompletedAt: "2026-08-01T00:03:00.000Z",
        formatValidator: "png-structure-v1",
        id: "attachment-1",
        malwareScanCompletedAt: "2026-08-01T00:02:30.000Z",
        malwareScanner: "clamav",
        note: "브라우저 화면 증거",
        origin: "user_submitted",
        receivedAt: "2026-08-01T00:02:10.000Z",
        sha256: "b".repeat(64),
        status: "available",
        updatedAt: "2026-08-01T00:03:00.000Z",
        versionNumber: 1,
        workspaceId: "workspace-1",
      },
    ],
    case: {
      createdAt: "2026-08-01T00:00:00.000Z",
      detectionId: "detection-1",
      id: "case-1",
      status: "reviewing",
      subjectUrl: "https://example.test/copied",
      timeline: [
        {
          at: "2026-08-01T00:00:00.000Z",
          id: "timeline-1",
          note: "증거 수집 시작",
          toStatus: "new",
          type: "created",
        },
      ],
      title: "봄의 초상 무단 사용 의심",
      updatedAt: "2026-08-01T00:00:00.000Z",
      workId: "work-1",
      workspaceId: "workspace-1",
    },
    captures: [
      {
        capturedAt: "2026-08-01T00:05:00.000Z",
        caseId: "case-1",
        completedAt: "2026-08-01T00:05:00.000Z",
        contentType: "text/html",
        finalUrl: "https://example.test/copied",
        httpStatus: 200,
        id: "capture-1",
        requestedAt: "2026-08-01T00:04:00.000Z",
        requestedBySubject: "artist-1",
        sha256: "c".repeat(64),
        sizeBytes: 4096,
        sourceUrl: "https://example.test/copied",
        status: "captured",
        updatedAt: "2026-08-01T00:05:00.000Z",
        versionNumber: 1,
        workspaceId: "workspace-1",
      },
      {
        caseId: "case-1",
        completedAt: "2026-08-01T00:06:00.000Z",
        errorCode: "http_status",
        errorMessage: "캡처 대상이 HTTP 503 상태를 반환했습니다.",
        id: "capture-2",
        requestedAt: "2026-08-01T00:05:30.000Z",
        requestedBySubject: "artist-1",
        sourceUrl: "https://example.test/copied",
        status: "failed",
        updatedAt: "2026-08-01T00:06:00.000Z",
        versionNumber: 2,
        workspaceId: "workspace-1",
      },
    ],
    detection: {
      createdAt: "2026-08-01T00:00:00.000Z",
      detectedAt: "2026-08-01T00:00:00.000Z",
      domain: "example.test",
      firstSeenAt: "2026-08-01T00:00:00.000Z",
      id: "detection-1",
      lastSeenAt: "2026-08-01T00:00:00.000Z",
      matchType: "exact",
      occurrenceCount: 1,
      provider: "test-provider",
      reviewNote: "계약 없음",
      reviewStatus: "suspected_infringement",
      reviewedAt: "2026-08-01T00:00:00.000Z",
      sourceUrl: "https://example.test/copied",
      updatedAt: "2026-08-01T00:00:00.000Z",
      workId: "work-1",
      workspaceId: "workspace-1",
    },
    deliveries: [],
    disclosures: [
      "이 문서는 기록의 스냅샷이며 공식 저작권 등록 증명서가 아닙니다.",
      "탐지 결과는 침해 여부의 법적 판정이 아닙니다.",
    ],
    files: [
      {
        actualSizeBytes: 1024,
        clientSha256: "a".repeat(64),
        contentType: "image/png",
        createdAt: "2026-08-01T00:00:00.000Z",
        detectedContentType: "image/png",
        expectedSizeBytes: 1024,
        expiresAt: "2026-08-01T00:15:00.000Z",
        fileKind: "source",
        fileName: "원본.png",
        id: "file-1",
        receivedAt: "2026-08-01T00:00:10.000Z",
        sha256: "a".repeat(64),
        status: "quarantined",
        updatedAt: "2026-08-01T00:00:10.000Z",
        versionNumber: 1,
        workId: "work-1",
        workspaceId: "workspace-1",
      },
    ],
    generatedAt: "2026-08-01T00:00:00.000Z",
    generatedBySubject: "artist-1",
    inboundResponses: [],
    licenses: [],
    packageId: "evidence-1",
    recordOrigins: {
      attachments: "user_submitted",
      case: "user_submitted",
      captures: "system_generated",
      detection: "provider_recorded",
      deliveries: "system_generated",
      files: "system_generated",
      licenses: "user_submitted",
      inboundResponses: "user_submitted",
      responses: "user_submitted",
      work: "user_submitted",
    },
    responses: [
      {
        approvedAt: "2026-08-01T00:07:00.000Z",
        approvedBySubject: "artist-1",
        approvedRevision: {
          body: "작품 사용 중단과 삭제를 요청합니다.",
          channel: "email",
          createdAt: "2026-08-01T00:06:00.000Z",
          createdBySubject: "artist-1",
          recipientAddress: "rights@example.test",
          recipientName: "Example Rights Team",
          revisionNumber: 2,
          subject: "작품 사용 중단 요청",
        },
        caseId: "case-1",
        createdAt: "2026-08-01T00:05:00.000Z",
        createdBySubject: "artist-1",
        id: "response-1",
        responseType: "takedown_request",
        status: "approved",
        workspaceId: "workspace-1",
      },
    ],
    schemaVersion: 1,
    work: {
      authoredAt: "2026-06-01T00:00:00.000Z",
      createdAt: "2026-07-01T00:00:00.000Z",
      createdBySubject: "artist-1",
      currentRevisionNumber: 1,
      description: "상업 일러스트레이션",
      id: "work-1",
      firstPublishedAt: "2026-06-10T00:00:00.000Z",
      publicationUrls: ["https://portfolio.example/spring"],
      revisions: [
        {
          authoredAt: "2026-06-01T00:00:00.000Z",
          changedAt: "2026-07-01T00:00:00.000Z",
          changedBySubject: "artist-1",
          description: "상업 일러스트레이션",
          firstPublishedAt: "2026-06-10T00:00:00.000Z",
          publicationUrls: ["https://portfolio.example/spring"],
          revisionNumber: 1,
          title: "봄의 초상",
        },
      ],
      status: "active",
      title: "봄의 초상",
      updatedAt: "2026-08-01T00:00:00.000Z",
      workspaceId: "workspace-1",
    },
    workspaceId: "workspace-1",
  };
}

async function firstAvailable(
  candidates: string[],
): Promise<string | undefined> {
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // 다음 후보를 확인한다.
    }
  }

  return undefined;
}
