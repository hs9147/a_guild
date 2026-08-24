import { createHash } from "node:crypto";

import {
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type {
  MonitoringProviderBillingSourceStore,
  StoreMonitoringProviderBillingSourceInput,
} from "@artist-guild/domain";

import { monitoringProviderBillingSourceObjectKey } from "../monitoring/monitoring-provider-billing-source-object-key.js";
import { deleteS3ObjectVersions } from "./s3-versioned-object-deletion.js";

export interface S3MonitoringProviderBillingSourceStoreOptions {
  client?: S3Client;
  endpoint?: string;
  expectedBucketOwner?: string;
  forcePathStyle?: boolean;
  kmsKeyId?: string;
  region?: string;
}

export class S3MonitoringProviderBillingSourceStore
  implements MonitoringProviderBillingSourceStore
{
  private readonly bucket: string;
  private readonly client: S3Client;
  private readonly expectedBucketOwner: string | undefined;
  private readonly kmsKeyId: string | undefined;

  constructor(
    bucket: string,
    options: S3MonitoringProviderBillingSourceStoreOptions = {},
  ) {
    this.bucket = bucket.trim();
    if (!this.bucket) {
      throw new Error("청구 원문 S3 bucket 이름이 필요합니다.");
    }
    this.expectedBucketOwner = options.expectedBucketOwner;
    this.kmsKeyId = options.kmsKeyId;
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
    input: StoreMonitoringProviderBillingSourceInput,
  ): Promise<string> {
    const objectKey = monitoringProviderBillingSourceObjectKey(input);
    const checksum = Buffer.from(input.sha256, "hex").toString("base64");
    const referenceSha256 = createHash("sha256")
      .update(input.sourceReference)
      .digest("hex");
    const response = await this.client.send(
      new PutObjectCommand({
        Body: input.bytes,
        Bucket: this.bucket,
        ChecksumAlgorithm: "SHA256",
        ChecksumSHA256: checksum,
        ContentLength: input.bytes.byteLength,
        ContentType: input.contentType,
        Key: objectKey,
        Metadata: {
          "content-sha256": input.sha256,
          provider: encodeURIComponent(input.provider),
          "source-reference-sha256": referenceSha256,
          "workspace-id": encodeURIComponent(input.workspaceId),
        },
        ServerSideEncryption: this.kmsKeyId ? "aws:kms" : "AES256",
        ...(this.expectedBucketOwner
          ? { ExpectedBucketOwner: this.expectedBucketOwner }
          : {}),
        ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
      }),
    );
    if (response.ChecksumSHA256 && response.ChecksumSHA256 !== checksum) {
      throw new Error("저장된 청구 원문의 S3 checksum이 일치하지 않습니다.");
    }
    return objectKey;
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
}
