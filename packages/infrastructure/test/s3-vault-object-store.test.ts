import { createHash } from "node:crypto";

import {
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
