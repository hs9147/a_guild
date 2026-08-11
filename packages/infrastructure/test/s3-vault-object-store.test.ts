import { createHash } from "node:crypto";

import {
  CopyObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { VaultObjectNotFoundError } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import { S3VaultObjectStore } from "../src/index.js";

describe("S3VaultObjectStore", () => {
  it("creates a short-lived, encrypted, checksum-bound upload target", async () => {
    let capturedCommand: PutObjectCommand | undefined;
    let capturedExpiry = 0;
    const signer = (async (
      _client: S3Client,
      command: PutObjectCommand,
      options: { expiresIn?: number },
    ) => {
      capturedCommand = command;
      capturedExpiry = options.expiresIn ?? 0;
      return "https://vault.example.test/signed-upload";
    }) as typeof getSignedUrl;
    const store = new S3VaultObjectStore("source-vault", {
      client: new S3Client({
        credentials: {
          accessKeyId: "test",
          secretAccessKey: "test",
        },
        region: "ap-northeast-2",
      }),
      kmsKeyId: "test-kms-key",
      signer,
    });
    const checksumHex = createHash("sha256")
      .update("test")
      .digest("hex");
    const target = await store.createUploadTarget({
      clientSha256: checksumHex,
      contentType: "image/png",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      fileId: "file-1",
      objectKey: "quarantine/workspace/work/file-1",
      sizeBytes: 4,
    });

    expect(target).toMatchObject({
      headers: {
        "content-type": "image/png",
        "x-amz-checksum-sha256": Buffer.from(
          checksumHex,
          "hex",
        ).toString("base64"),
        "x-amz-server-side-encryption": "aws:kms",
        "x-amz-server-side-encryption-aws-kms-key-id":
          "test-kms-key",
      },
      method: "PUT",
      url: "https://vault.example.test/signed-upload",
    });
    expect(capturedExpiry).toBeGreaterThan(0);
    expect(capturedExpiry).toBeLessThanOrEqual(60);
    expect(capturedCommand?.input).toMatchObject({
      Bucket: "source-vault",
      ContentLength: 4,
      ContentType: "image/png",
      Key: "quarantine/workspace/work/file-1",
      ServerSideEncryption: "aws:kms",
    });
  });

  it("creates a short-lived attachment download without exposing its object key", async () => {
    let capturedCommand: GetObjectCommand | undefined;
    let capturedExpiry = 0;
    const signer = (async (
      _client: S3Client,
      command: GetObjectCommand,
      options: { expiresIn?: number },
    ) => {
      capturedCommand = command;
      capturedExpiry = options.expiresIn ?? 0;
      return "https://vault.example.test/signed-download";
    }) as typeof getSignedUrl;
    const store = new S3VaultObjectStore("case-evidence-vault", {
      client: new S3Client({
        credentials: {
          accessKeyId: "test",
          secretAccessKey: "test",
        },
        region: "ap-northeast-2",
      }),
      expectedBucketOwner: "123456789012",
      signer,
    });
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

    const target = await store.createDownloadTarget({
      contentType: "image/png",
      expiresAt,
      fileId: "attachment-1",
      fileName: "제출 증거.png",
      objectKey: "case-evidence/workspace/case/attachment/sha256",
    });

    expect(target).toEqual({
      expiresAt,
      headers: {},
      method: "GET",
      url: "https://vault.example.test/signed-download",
    });
    expect(target).not.toHaveProperty("objectKey");
    expect(capturedExpiry).toBeGreaterThan(0);
    expect(capturedExpiry).toBeLessThanOrEqual(300);
    expect(capturedCommand).toBeInstanceOf(GetObjectCommand);
    expect(capturedCommand?.input).toMatchObject({
      Bucket: "case-evidence-vault",
      ExpectedBucketOwner: "123456789012",
      Key: "case-evidence/workspace/case/attachment/sha256",
      ResponseContentType: "image/png",
    });
    expect(capturedCommand?.input.ResponseContentDisposition).toContain(
      "attachment;",
    );
    expect(capturedCommand?.input.ResponseContentDisposition).toContain(
      "filename*=UTF-8''",
    );
  });

  it("streams the stored bytes to calculate the authoritative SHA-256", async () => {
    const bytes = Buffer.from("vault-object");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const client = {
      send: async () => ({
        Body: (async function* () {
          yield bytes.subarray(0, 4);
          yield bytes.subarray(4);
        })(),
        ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
        ChecksumType: "FULL_OBJECT",
        ContentType: "image/webp",
      }),
    } as unknown as S3Client;
    const store = new S3VaultObjectStore("source-vault", { client });

    await expect(
      store.inspectAndHash("quarantine/workspace/work/file-1"),
    ).resolves.toEqual({
      contentType: "image/webp",
      headBytes: Uint8Array.from(bytes),
      sha256,
      sizeBytes: bytes.byteLength,
    });
  });

  it("copies a validated source to an encrypted immutable key and verifies its checksum", async () => {
    const sha256 = createHash("sha256")
      .update("source")
      .digest("hex");
    let command: CopyObjectCommand | undefined;
    const client = {
      send: async (candidate: CopyObjectCommand) => {
        command = candidate;
        return {
          CopyObjectResult: {
            ChecksumSHA256: Buffer.from(sha256, "hex").toString(
              "base64",
            ),
          },
        };
      },
    } as unknown as S3Client;
    const store = new S3VaultObjectStore("source-vault", {
      client,
      kmsKeyId: "source-key",
    });

    await store.copyObject({
      contentType: "image/png",
      destinationObjectKey:
        "source/workspace/work/file/sha256",
      sha256,
      sourceObjectKey: "quarantine/workspace/work/file name",
    });

    expect(command).toBeInstanceOf(CopyObjectCommand);
    expect(command?.input).toMatchObject({
      Bucket: "source-vault",
      ChecksumAlgorithm: "SHA256",
      ContentType: "image/png",
      CopySource:
        "source-vault/quarantine/workspace/work/file%20name",
      Key: "source/workspace/work/file/sha256",
      Metadata: { "source-sha256": sha256 },
      MetadataDirective: "REPLACE",
      SSEKMSKeyId: "source-key",
      ServerSideEncryption: "aws:kms",
    });
  });

  it("stores a derivative with an authoritative checksum", async () => {
    const body = Uint8Array.from(Buffer.from("webp-derivative"));
    let command: PutObjectCommand | undefined;
    const client = {
      send: async (candidate: PutObjectCommand) => {
        command = candidate;
        return {};
      },
    } as unknown as S3Client;
    const store = new S3VaultObjectStore("public-vault", {
      client,
    });

    const result = await store.storeObject({
      body,
      contentType: "image/webp",
      metadata: {
        "source-file-id": "file-1",
      },
      objectKey: "public/workspace/work/file/monitoring-v1.webp",
    });
    const sha256 = createHash("sha256").update(body).digest("hex");

    expect(result).toEqual({
      sha256,
      sizeBytes: body.byteLength,
    });
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command?.input).toMatchObject({
      Bucket: "public-vault",
      ChecksumSHA256: Buffer.from(sha256, "hex").toString(
        "base64",
      ),
      ContentLength: body.byteLength,
      ContentType: "image/webp",
      Key: "public/workspace/work/file/monitoring-v1.webp",
      Metadata: { "source-file-id": "file-1" },
      ServerSideEncryption: "AES256",
    });
  });

  it("exposes stored bytes as a normalized scan stream", async () => {
    const client = {
      send: async () => ({
        Body: (async function* () {
          yield "vault-";
          yield Uint8Array.from(Buffer.from("object"));
        })(),
      }),
    } as unknown as S3Client;
    const store = new S3VaultObjectStore("source-vault", { client });
    const source = await store.readObject(
      "quarantine/workspace/work/file-1",
    );
    const chunks: Uint8Array[] = [];

    for await (const chunk of source) {
      chunks.push(chunk);
    }

    expect(Buffer.concat(chunks)).toEqual(Buffer.from("vault-object"));
  });

  it("maps an S3 404 to a Vault object-not-found error", async () => {
    const client = {
      send: async () => {
        throw {
          $metadata: { httpStatusCode: 404 },
          name: "NoSuchKey",
        };
      },
    } as unknown as S3Client;
    const store = new S3VaultObjectStore("source-vault", { client });

    await expect(
      store.inspectAndHash("missing"),
    ).rejects.toBeInstanceOf(VaultObjectNotFoundError);
    await expect(store.readObject("missing")).rejects.toBeInstanceOf(
      VaultObjectNotFoundError,
    );
  });
});
