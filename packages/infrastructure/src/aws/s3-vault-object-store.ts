import { createHash } from "node:crypto";

import {
  CopyObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type {
  VaultDownloadTargetResponse,
  VaultUploadTargetResponse,
} from "@artist-guild/contracts";
import {
  VAULT_SIGNATURE_SAMPLE_SIZE,
  VaultObjectNotFoundError,
  type CopyVaultObjectInput,
  type CreateVaultDownloadTargetInput,
  type CreateVaultUploadTargetInput,
  type StoreVaultObjectInput,
  type VaultObjectInspection,
  type VaultObjectStore,
  type VaultStoredObject,
} from "@artist-guild/domain";

import { deleteS3ObjectVersions } from "./s3-versioned-object-deletion.js";

type SignedUrlFactory = typeof getSignedUrl;

export interface S3VaultObjectStoreOptions {
  client?: S3Client;
  endpoint?: string;
  expectedBucketOwner?: string;
  forcePathStyle?: boolean;
  kmsKeyId?: string;
  region?: string;
  signer?: SignedUrlFactory;
}

export class S3VaultObjectStore implements VaultObjectStore {
  private readonly bucket: string;
  private readonly client: S3Client;
  private readonly expectedBucketOwner: string | undefined;
  private readonly kmsKeyId: string | undefined;
  private readonly signer: SignedUrlFactory;

  constructor(
    bucket: string,
    options: S3VaultObjectStoreOptions = {},
  ) {
    const normalizedBucket = bucket.trim();

    if (!normalizedBucket) {
      throw new Error("Vault S3 bucket 이름이 필요합니다.");
    }

    this.bucket = normalizedBucket;
    this.expectedBucketOwner = options.expectedBucketOwner;
    this.kmsKeyId = options.kmsKeyId;
    this.signer = options.signer ?? getSignedUrl;
    this.client =
      options.client ??
      new S3Client({
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...(options.forcePathStyle !== undefined
          ? { forcePathStyle: options.forcePathStyle }
          : {}),
        ...(options.region ? { region: options.region } : {}),
      });
  }

  async createUploadTarget(
    input: CreateVaultUploadTargetInput,
  ): Promise<VaultUploadTargetResponse> {
    const checksum = Buffer.from(input.clientSha256, "hex").toString(
      "base64",
    );
    const serverSideEncryption = this.kmsKeyId ? "aws:kms" : "AES256";
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      ContentLength: input.sizeBytes,
      ContentType: input.contentType,
      Key: input.objectKey,
      Metadata: {
        "vault-file-id": input.fileId,
      },
      ServerSideEncryption: serverSideEncryption,
      ChecksumSHA256: checksum,
      ...(this.expectedBucketOwner
        ? { ExpectedBucketOwner: this.expectedBucketOwner }
        : {}),
      ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
    });
    const secondsUntilExpiry = Math.max(
      1,
      Math.floor(
        (new Date(input.expiresAt).getTime() - Date.now()) / 1_000,
      ),
    );
    const url = await this.signer(this.client, command, {
      expiresIn: secondsUntilExpiry,
      unhoistableHeaders: new Set(
        [
          "x-amz-meta-vault-file-id",
          "x-amz-checksum-sha256",
        ],
      ),
    });
    const headers: Record<string, string> = {
      "content-type": input.contentType,
      "x-amz-meta-vault-file-id": input.fileId,
      "x-amz-server-side-encryption": serverSideEncryption,
    };

    headers["x-amz-checksum-sha256"] = checksum;

    if (this.expectedBucketOwner) {
      headers["x-amz-expected-bucket-owner"] =
        this.expectedBucketOwner;
    }

    if (this.kmsKeyId) {
      headers["x-amz-server-side-encryption-aws-kms-key-id"] =
        this.kmsKeyId;
    }

    return {
      expiresAt: input.expiresAt,
      headers,
      method: "PUT",
      url,
    };
  }

  async createDownloadTarget(
    input: CreateVaultDownloadTargetInput,
  ): Promise<VaultDownloadTargetResponse> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ResponseContentDisposition: contentDisposition(input.fileName),
      ResponseContentType: input.contentType,
      ...(this.expectedBucketOwner
        ? { ExpectedBucketOwner: this.expectedBucketOwner }
        : {}),
    });
    const secondsUntilExpiry = Math.max(
      1,
      Math.floor(
        (new Date(input.expiresAt).getTime() - Date.now()) / 1_000,
      ),
    );
    const url = await this.signer(this.client, command, {
      expiresIn: secondsUntilExpiry,
    });

    return {
      expiresAt: input.expiresAt,
      headers: {},
      method: "GET",
      url,
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    await deleteS3ObjectVersions({
      bucket: this.bucket,
      client: this.client,
      ...(this.expectedBucketOwner
        ? { expectedBucketOwner: this.expectedBucketOwner }
        : {}),
      objectKey,
    });
  }

  async copyObject(input: CopyVaultObjectInput): Promise<void> {
    const serverSideEncryption = this.kmsKeyId
      ? "aws:kms"
      : "AES256";
    const encodedSourceKey = input.sourceObjectKey
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");

    const response = await this.client.send(
      new CopyObjectCommand({
        Bucket: this.bucket,
        ChecksumAlgorithm: "SHA256",
        ContentType: input.contentType,
        CopySource: `${this.bucket}/${encodedSourceKey}`,
        Key: input.destinationObjectKey,
        Metadata: {
          "source-sha256": input.sha256,
        },
        MetadataDirective: "REPLACE",
        ServerSideEncryption: serverSideEncryption,
        ...(this.expectedBucketOwner
          ? {
              ExpectedBucketOwner: this.expectedBucketOwner,
              ExpectedSourceBucketOwner:
                this.expectedBucketOwner,
            }
          : {}),
        ...(this.kmsKeyId
          ? { SSEKMSKeyId: this.kmsKeyId }
          : {}),
      }),
    );
    const expectedChecksum = Buffer.from(
      input.sha256,
      "hex",
    ).toString("base64");

    if (
      response.CopyObjectResult?.ChecksumSHA256 !==
      expectedChecksum
    ) {
      throw new Error(
        "불변 source 복사본의 SHA-256 checksum이 일치하지 않습니다.",
      );
    }
  }

  async inspectAndHash(
    objectKey: string,
  ): Promise<VaultObjectInspection> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          ChecksumMode: "ENABLED",
          Key: objectKey,
          ...(this.expectedBucketOwner
            ? { ExpectedBucketOwner: this.expectedBucketOwner }
            : {}),
        }),
      );

      if (!isAsyncIterable(response.Body)) {
        throw new Error("S3 객체 본문이 없습니다.");
      }

      const hash = createHash("sha256");
      const headBytes = Buffer.alloc(VAULT_SIGNATURE_SAMPLE_SIZE);
      let headLength = 0;
      let sizeBytes = 0;

      for await (const chunk of response.Body) {
        const bytes =
          typeof chunk === "string"
            ? Buffer.from(chunk)
            : Buffer.from(chunk);
        hash.update(bytes);

        if (headLength < VAULT_SIGNATURE_SAMPLE_SIZE) {
          const copyLength = Math.min(
            bytes.byteLength,
            VAULT_SIGNATURE_SAMPLE_SIZE - headLength,
          );
          bytes.copy(headBytes, headLength, 0, copyLength);
          headLength += copyLength;
        }

        sizeBytes += bytes.byteLength;
      }

      const sha256 = hash.digest("hex");

      if (
        response.ChecksumSHA256 &&
        response.ChecksumType === "FULL_OBJECT" &&
        response.ChecksumSHA256 !==
          Buffer.from(sha256, "hex").toString("base64")
      ) {
        throw new Error("S3 객체 checksum이 실제 바이트와 다릅니다.");
      }

      return {
        contentType:
          response.ContentType?.split(";", 1)[0]?.trim().toLowerCase() ??
          "application/octet-stream",
        headBytes: Uint8Array.from(
          headBytes.subarray(0, headLength),
        ),
        sha256,
        sizeBytes,
      };
    } catch (error) {
      if (isS3NotFound(error)) {
        throw new VaultObjectNotFoundError(
          "S3 Vault 객체를 찾을 수 없습니다.",
        );
      }

      throw error;
    }
  }

  async readObject(
    objectKey: string,
  ): Promise<AsyncIterable<Uint8Array>> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
          ...(this.expectedBucketOwner
            ? { ExpectedBucketOwner: this.expectedBucketOwner }
            : {}),
        }),
      );

      if (!isAsyncIterable(response.Body)) {
        throw new Error("S3 객체 본문이 없습니다.");
      }

      return normalizedBody(response.Body);
    } catch (error) {
      if (isS3NotFound(error)) {
        throw new VaultObjectNotFoundError(
          "S3 Vault 객체를 찾을 수 없습니다.",
        );
      }

      throw error;
    }
  }

  async storeObject(
    input: StoreVaultObjectInput,
  ): Promise<VaultStoredObject> {
    const body = Buffer.from(
      input.body.buffer,
      input.body.byteOffset,
      input.body.byteLength,
    );
    const sha256 = createHash("sha256").update(body).digest("hex");
    const serverSideEncryption = this.kmsKeyId
      ? "aws:kms"
      : "AES256";

    await this.client.send(
      new PutObjectCommand({
        Body: body,
        Bucket: this.bucket,
        ChecksumSHA256: Buffer.from(sha256, "hex").toString(
          "base64",
        ),
        ContentLength: body.byteLength,
        ContentType: input.contentType,
        Key: input.objectKey,
        Metadata: input.metadata,
        ServerSideEncryption: serverSideEncryption,
        ...(this.expectedBucketOwner
          ? { ExpectedBucketOwner: this.expectedBucketOwner }
          : {}),
        ...(this.kmsKeyId
          ? { SSEKMSKeyId: this.kmsKeyId }
          : {}),
      }),
    );

    return {
      sha256,
      sizeBytes: body.byteLength,
    };
  }
}

function contentDisposition(fileName: string): string {
  const fallback = fileName
    .replace(/[^A-Za-z0-9._-]/gu, "_")
    .slice(0, 255) || "evidence";
  const encoded = encodeURIComponent(fileName).replace(
    /[!'()*]/gu,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function isS3NotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as {
    $metadata?: { httpStatusCode?: number };
    name?: string;
  };

  return (
    candidate.$metadata?.httpStatusCode === 404 ||
    candidate.name === "NoSuchKey" ||
    candidate.name === "NotFound"
  );
}

function isAsyncIterable(
  value: unknown,
): value is AsyncIterable<string | Uint8Array> {
  return (
    typeof value === "object" &&
    value !== null &&
    Symbol.asyncIterator in value
  );
}

async function* normalizedBody(
  body: AsyncIterable<string | Uint8Array>,
): AsyncIterable<Uint8Array> {
  for await (const chunk of body) {
    yield Uint8Array.from(
      typeof chunk === "string" ? Buffer.from(chunk) : chunk,
    );
  }
}
