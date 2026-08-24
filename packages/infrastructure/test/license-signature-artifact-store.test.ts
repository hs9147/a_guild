import { createHash } from "node:crypto";

import {
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { LicenseSignatureArtifactStoreError } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryLicenseSignatureArtifactStore,
  S3LicenseSignatureArtifactStore,
} from "../src/index.js";

const archivedAt = "2026-08-11T00:00:00.000Z";

describe("license signature artifact stores", () => {
  it("stores immutable, integrity-checked in-memory artifacts idempotently", async () => {
    const store = new InMemoryLicenseSignatureArtifactStore();
    const bytes = new TextEncoder().encode("%PDF-1.7\nsource");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const input = {
      archivedAt,
      bytes,
      contentType: "application/pdf",
      envelopeId: "envelope-1",
      kind: "source_document" as const,
      sha256,
      workspaceId: "workspace-1",
    };

    const first = await store.store(input);
    const second = await store.store(input);
    const read = await store.read({
      contentType: input.contentType,
      envelopeId: input.envelopeId,
      kind: input.kind,
      sha256: input.sha256,
      sizeBytes: input.bytes.byteLength,
      workspaceId: input.workspaceId,
    });

    expect(second).toEqual(first);
    expect(read.bytes).toEqual(bytes);
    expect(first.objectKey).toContain(
      "workspaces/workspace-1/license-signatures/envelope-1/source_document",
    );
    await expect(
      store.store({ ...input, sha256: "a".repeat(64) }),
    ).rejects.toBeInstanceOf(LicenseSignatureArtifactStoreError);
  });

  it("streams and verifies every byte and Object Lock metadata before returning S3 artifacts", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\nsource");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    let captured: GetObjectCommand | undefined;
    const body = {
      async *[Symbol.asyncIterator]() {
        yield bytes.slice(0, 5);
        yield bytes.slice(5);
      },
    };
    const client = {
      send: async (command: GetObjectCommand) => {
        captured = command;
        return {
          Body: body,
          ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
          ChecksumType: "FULL_OBJECT",
          ContentLength: bytes.byteLength,
          ContentType: "application/pdf",
          Metadata: {
            "content-sha256": sha256,
            "envelope-id": "envelope-1",
            kind: "source_document",
            "workspace-id": "workspace-1",
          },
          ObjectLockMode: "COMPLIANCE",
          ObjectLockRetainUntilDate: new Date("2033-08-11T00:00:00.000Z"),
        };
      },
    } as unknown as S3Client;
    const store = new S3LicenseSignatureArtifactStore("signature-worm", {
      client,
      expectedBucketOwner: "123456789012",
    });

    await expect(store.read({
      contentType: "application/pdf",
      envelopeId: "envelope-1",
      kind: "source_document",
      sha256,
      sizeBytes: bytes.byteLength,
      workspaceId: "workspace-1",
    })).resolves.toEqual({
      bytes,
      contentType: "application/pdf",
      sha256,
      sizeBytes: bytes.byteLength,
    });
    expect(captured).toBeInstanceOf(GetObjectCommand);
    expect(captured?.input).toMatchObject({
      Bucket: "signature-worm",
      ChecksumMode: "ENABLED",
      ExpectedBucketOwner: "123456789012",
    });
  });

  it("requests S3 Object Lock compliance retention and no-overwrite storage", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\ncompleted");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    let captured: PutObjectCommand | undefined;
    const client = {
      send: async (command: PutObjectCommand) => {
        captured = command;
        return {
          ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
        };
      },
    } as unknown as S3Client;
    const store = new S3LicenseSignatureArtifactStore("signature-worm", {
      client,
      expectedBucketOwner: "123456789012",
      kmsKeyId: "kms-signature",
      retentionDays: 365,
    });

    const result = await store.store({
      archivedAt,
      bytes,
      contentType: "application/pdf",
      envelopeId: "envelope-1",
      kind: "completed_document",
      sha256,
      workspaceId: "workspace-1",
    });

    expect(captured).toBeInstanceOf(PutObjectCommand);
    expect(captured?.input).toMatchObject({
      Bucket: "signature-worm",
      ChecksumAlgorithm: "SHA256",
      ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
      ExpectedBucketOwner: "123456789012",
      IfNoneMatch: "*",
      Key: result.objectKey,
      ObjectLockMode: "COMPLIANCE",
      SSEKMSKeyId: "kms-signature",
      ServerSideEncryption: "aws:kms",
    });
    expect(captured?.input.ObjectLockRetainUntilDate?.toISOString()).toBe(
      "2027-08-11T00:00:00.000Z",
    );
  });

  it("accepts an existing object only after checksum and WORM metadata verification", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\nsource");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const checksum = Buffer.from(sha256, "hex").toString("base64");
    const client = {
      send: async (command: HeadObjectCommand | PutObjectCommand) => {
        if (command instanceof PutObjectCommand) {
          throw Object.assign(new Error("exists"), {
            $metadata: { httpStatusCode: 412 },
            name: "PreconditionFailed",
          });
        }
        return {
          ChecksumSHA256: checksum,
          ContentLength: bytes.byteLength,
          ContentType: "application/pdf",
          Metadata: {
            "archived-at": archivedAt,
            "content-sha256": sha256,
          },
          ObjectLockMode: "COMPLIANCE",
          ObjectLockRetainUntilDate: new Date("2033-08-11T00:00:00.000Z"),
        };
      },
    } as unknown as S3Client;
    const store = new S3LicenseSignatureArtifactStore("signature-worm", {
      client,
    });

    await expect(
      store.store({
        archivedAt: "2026-08-12T00:00:00.000Z",
        bytes,
        contentType: "application/pdf",
        envelopeId: "envelope-1",
        kind: "source_document",
        sha256,
        workspaceId: "workspace-1",
      }),
    ).resolves.toMatchObject({ archivedAt, sha256 });
  });
});
