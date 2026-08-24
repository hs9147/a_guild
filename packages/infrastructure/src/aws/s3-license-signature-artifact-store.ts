import { createHash } from "node:crypto";

import {
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  LicenseSignatureArtifactStoreError,
  type LicenseSignatureArtifactStore,
  type ReadLicenseSignatureArtifactInput,
  type ReadLicenseSignatureArtifactResult,
  type StoreLicenseSignatureArtifactInput,
  type StoredLicenseSignatureArtifact,
} from "@artist-guild/domain";

import { licenseSignatureArtifactObjectKey } from "../memory/in-memory-license-signature-artifact-store.js";
import { deleteS3ObjectVersions } from "./s3-versioned-object-deletion.js";

export interface S3LicenseSignatureArtifactStoreOptions {
  client?: S3Client;
  endpoint?: string;
  expectedBucketOwner?: string;
  forcePathStyle?: boolean;
  kmsKeyId?: string;
  region?: string;
  retentionDays?: number;
}

export class S3LicenseSignatureArtifactStore
  implements LicenseSignatureArtifactStore
{
  private readonly bucket: string;
  private readonly client: S3Client;
  private readonly expectedBucketOwner: string | undefined;
  private readonly kmsKeyId: string | undefined;
  private readonly retentionDays: number;

  constructor(
    bucket: string,
    options: S3LicenseSignatureArtifactStoreOptions = {},
  ) {
    this.bucket = bucket.trim();
    if (!this.bucket) throw new Error("전자서명 산출물 S3 bucket이 필요합니다.");
    this.expectedBucketOwner = options.expectedBucketOwner;
    this.kmsKeyId = options.kmsKeyId;
    this.retentionDays = options.retentionDays ?? 2_555;
    if (!Number.isSafeInteger(this.retentionDays) || this.retentionDays < 1) {
      throw new Error("전자서명 산출물 보존 일수가 올바르지 않습니다.");
    }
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

  async store(
    input: StoreLicenseSignatureArtifactInput,
  ): Promise<StoredLicenseSignatureArtifact> {
    assertIntegrity(input);
    const objectKey = licenseSignatureArtifactObjectKey(input);
    const checksum = Buffer.from(input.sha256, "hex").toString("base64");
    const archivedAt = new Date(input.archivedAt).toISOString();
    const retainUntil = new Date(
      new Date(archivedAt).getTime() + this.retentionDays * 86_400_000,
    );
    try {
      const response = await this.client.send(
        new PutObjectCommand({
          Body: input.bytes,
          Bucket: this.bucket,
          ChecksumAlgorithm: "SHA256",
          ChecksumSHA256: checksum,
          ContentLength: input.bytes.byteLength,
          ContentType: input.contentType,
          IfNoneMatch: "*",
          Key: objectKey,
          Metadata: {
            "archived-at": archivedAt,
            "content-sha256": input.sha256,
            "envelope-id": encodeURIComponent(input.envelopeId),
            kind: input.kind,
            "workspace-id": encodeURIComponent(input.workspaceId),
          },
          ObjectLockMode: "COMPLIANCE",
          ObjectLockRetainUntilDate: retainUntil,
          ServerSideEncryption: this.kmsKeyId ? "aws:kms" : "AES256",
          ...(this.expectedBucketOwner
            ? { ExpectedBucketOwner: this.expectedBucketOwner }
            : {}),
          ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
        }),
      );
      if (response.ChecksumSHA256 && response.ChecksumSHA256 !== checksum) {
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_integrity_failed",
          "보관된 전자서명 산출물의 S3 checksum이 일치하지 않습니다.",
        );
      }
    } catch (error) {
      if (!isPreconditionFailure(error)) {
        if (error instanceof LicenseSignatureArtifactStoreError) throw error;
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_store_unavailable",
          "전자서명 산출물을 WORM 저장소에 보관하지 못했습니다.",
          { cause: error },
        );
      }
      const existingArchivedAt = await this.assertExistingObject(
        input,
        objectKey,
        checksum,
      );
      return {
        archivedAt: existingArchivedAt,
        contentType: input.contentType,
        objectKey,
        sha256: input.sha256,
        sizeBytes: input.bytes.byteLength,
      };
    }
    return {
      archivedAt,
      contentType: input.contentType,
      objectKey,
      sha256: input.sha256,
      sizeBytes: input.bytes.byteLength,
    };
  }

  async read(
    input: ReadLicenseSignatureArtifactInput,
  ): Promise<ReadLicenseSignatureArtifactResult> {
    const objectKey = licenseSignatureArtifactObjectKey(input);
    try {
      const response = await this.client.send(new GetObjectCommand({
        Bucket: this.bucket,
        ChecksumMode: "ENABLED",
        Key: objectKey,
        ...(this.expectedBucketOwner
          ? { ExpectedBucketOwner: this.expectedBucketOwner }
          : {}),
      }));
      if (!isAsyncIterable(response.Body)) {
        throw new Error("S3 object body missing");
      }
      if (
        response.ContentType !== input.contentType ||
        response.ContentLength !== input.sizeBytes ||
        response.Metadata?.["content-sha256"] !== input.sha256 ||
        response.Metadata?.["envelope-id"] !== encodeURIComponent(input.envelopeId) ||
        response.Metadata?.kind !== input.kind ||
        response.Metadata?.["workspace-id"] !== encodeURIComponent(input.workspaceId) ||
        response.ObjectLockMode !== "COMPLIANCE" ||
        !response.ObjectLockRetainUntilDate
      ) {
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_integrity_failed",
          "전자서명 WORM 산출물 메타데이터가 원장과 일치하지 않습니다.",
        );
      }
      const chunks: Uint8Array[] = [];
      const hash = createHash("sha256");
      let sizeBytes = 0;
      for await (const chunk of response.Body) {
        const bytes = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
        sizeBytes += bytes.byteLength;
        if (sizeBytes > input.sizeBytes) {
          throw new LicenseSignatureArtifactStoreError(
            "signature_artifact_integrity_failed",
            "전자서명 WORM 산출물 크기가 원장과 일치하지 않습니다.",
          );
        }
        hash.update(bytes);
        chunks.push(Uint8Array.from(bytes));
      }
      const sha256 = hash.digest("hex");
      if (
        sizeBytes !== input.sizeBytes ||
        sha256 !== input.sha256 ||
        (response.ChecksumSHA256 &&
          response.ChecksumType === "FULL_OBJECT" &&
          response.ChecksumSHA256 !== Buffer.from(sha256, "hex").toString("base64"))
      ) {
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_integrity_failed",
          "전자서명 WORM 산출물 실제 바이트가 원장과 일치하지 않습니다.",
        );
      }
      const bytes = new Uint8Array(sizeBytes);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return {
        bytes,
        contentType: input.contentType,
        sha256,
        sizeBytes,
      };
    } catch (error) {
      if (error instanceof LicenseSignatureArtifactStoreError) throw error;
      throw new LicenseSignatureArtifactStoreError(
        isNotFound(error)
          ? "signature_artifact_not_found"
          : "signature_artifact_store_unavailable",
        isNotFound(error)
          ? "전자서명 WORM 산출물을 찾을 수 없습니다."
          : "전자서명 WORM 산출물을 읽지 못했습니다.",
        { cause: error },
      );
    }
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

  private async assertExistingObject(
    input: StoreLicenseSignatureArtifactInput,
    objectKey: string,
    checksum: string,
  ): Promise<string> {
    try {
      const existing = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          ChecksumMode: "ENABLED",
          Key: objectKey,
          ...(this.expectedBucketOwner
            ? { ExpectedBucketOwner: this.expectedBucketOwner }
            : {}),
        }),
      );
      if (
        existing.ChecksumSHA256 !== checksum ||
        existing.ContentLength !== input.bytes.byteLength ||
        existing.ContentType !== input.contentType ||
        existing.Metadata?.["content-sha256"] !== input.sha256 ||
        existing.ObjectLockMode !== "COMPLIANCE" ||
        !existing.ObjectLockRetainUntilDate
      ) {
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_conflict",
          "동일한 WORM 경로에 다른 전자서명 산출물이 이미 있습니다.",
        );
      }
      const archivedAt = new Date(
        existing.Metadata["archived-at"] ?? "",
      ).toISOString();
      if (existing.ObjectLockRetainUntilDate <= new Date(archivedAt)) {
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_conflict",
          "기존 전자서명 산출물의 WORM 보존 정보가 올바르지 않습니다.",
        );
      }
      return archivedAt;
    } catch (error) {
      if (error instanceof LicenseSignatureArtifactStoreError) throw error;
      throw new LicenseSignatureArtifactStoreError(
        "signature_artifact_store_unavailable",
        "기존 전자서명 WORM 산출물의 무결성을 확인하지 못했습니다.",
        { cause: error },
      );
    }
  }
}

function assertIntegrity(input: StoreLicenseSignatureArtifactInput) {
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength < 1) {
    throw new LicenseSignatureArtifactStoreError(
      "signature_artifact_invalid",
      "전자서명 보관 산출물이 비어 있습니다.",
    );
  }
  const actual = createHash("sha256").update(input.bytes).digest("hex");
  if (actual !== input.sha256) {
    throw new LicenseSignatureArtifactStoreError(
      "signature_artifact_integrity_failed",
      "전자서명 보관 산출물의 SHA-256이 일치하지 않습니다.",
    );
  }
  if (!Number.isFinite(new Date(input.archivedAt).getTime())) {
    throw new LicenseSignatureArtifactStoreError(
      "signature_artifact_invalid",
      "전자서명 산출물 보관 시각이 올바르지 않습니다.",
    );
  }
}

function isPreconditionFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    $metadata?: { httpStatusCode?: number };
    name?: string;
  };
  return (
    candidate.$metadata?.httpStatusCode === 412 ||
    candidate.name === "PreconditionFailed"
  );
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === "object" && value !== null && Symbol.asyncIterator in value;
}

function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    $metadata?: { httpStatusCode?: number };
    name?: string;
  };
  return candidate.$metadata?.httpStatusCode === 404 ||
    candidate.name === "NoSuchKey" || candidate.name === "NotFound";
}
