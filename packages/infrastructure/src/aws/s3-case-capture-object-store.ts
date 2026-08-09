import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type {
  CaseCaptureObjectStore,
  StoreCaseCaptureInput,
} from "@artist-guild/domain";

export interface S3CaseCaptureObjectStoreOptions {
  client?: S3Client;
  endpoint?: string;
  expectedBucketOwner?: string;
  forcePathStyle?: boolean;
  kmsKeyId?: string;
  region?: string;
}

export class S3CaseCaptureObjectStore
  implements CaseCaptureObjectStore
{
  private readonly bucket: string;
  private readonly client: S3Client;
  private readonly expectedBucketOwner: string | undefined;
  private readonly kmsKeyId: string | undefined;

  constructor(
    bucket: string,
    options: S3CaseCaptureObjectStoreOptions = {},
  ) {
    this.bucket = bucket.trim();

    if (!this.bucket) {
      throw new Error("사건 캡처 S3 bucket 이름이 필요합니다.");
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

  async store(input: StoreCaseCaptureInput): Promise<string> {
    const objectKey = captureObjectKey(input);
    const checksum = Buffer.from(input.sha256, "hex").toString("base64");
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
          "capture-id": input.captureId,
          "capture-type": input.captureType,
          "case-id": input.caseId,
          "content-sha256": input.sha256,
          "workspace-id": input.workspaceId,
        },
        ServerSideEncryption: this.kmsKeyId ? "aws:kms" : "AES256",
        ...(this.expectedBucketOwner
          ? { ExpectedBucketOwner: this.expectedBucketOwner }
          : {}),
        ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
      }),
    );

    if (response.ChecksumSHA256 && response.ChecksumSHA256 !== checksum) {
      throw new Error("저장된 사건 캡처의 S3 checksum이 일치하지 않습니다.");
    }

    return objectKey;
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        ...(this.expectedBucketOwner
          ? { ExpectedBucketOwner: this.expectedBucketOwner }
          : {}),
      }),
    );
  }
}

function captureObjectKey(input: StoreCaseCaptureInput): string {
  return [
    "case-captures",
    encodeURIComponent(input.workspaceId),
    encodeURIComponent(input.caseId),
    encodeURIComponent(input.captureId),
    `${input.sha256}.snapshot`,
  ].join("/");
}
