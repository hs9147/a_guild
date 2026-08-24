import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectVersionsCommand,
  type ObjectIdentifier,
  type S3Client,
} from "@aws-sdk/client-s3";

export interface DeleteS3ObjectVersionsInput {
  bucket: string;
  client: S3Client;
  expectedBucketOwner?: string;
  objectKey: string;
}

export async function deleteS3ObjectVersions(
  input: DeleteS3ObjectVersionsInput,
): Promise<void> {
  let objects = await listExactVersions(input);
  if (objects.length === 0) {
    await input.client.send(new DeleteObjectCommand({
      Bucket: input.bucket,
      Key: input.objectKey,
      ...(input.expectedBucketOwner
        ? { ExpectedBucketOwner: input.expectedBucketOwner }
        : {}),
    }));
    objects = await listExactVersions(input);
  }
  for (let index = 0; index < objects.length; index += 1_000) {
    const batch = objects.slice(index, index + 1_000);
    const response = await input.client.send(new DeleteObjectsCommand({
      Bucket: input.bucket,
      Delete: { Objects: batch, Quiet: true },
      ...(input.expectedBucketOwner
        ? { ExpectedBucketOwner: input.expectedBucketOwner }
        : {}),
    }));
    if ((response.Errors?.length ?? 0) > 0) {
      const summary = response.Errors!.slice(0, 5)
        .map((error) => `${error.Code ?? "Unknown"}:${error.Message ?? "delete failed"}`)
        .join(", ");
      throw new Error(`S3 객체 버전 파기에 실패했습니다: ${summary}`);
    }
  }
  const remaining = await listExactVersions(input);
  if (remaining.length > 0) {
    throw new Error("S3 객체 버전이 삭제 후에도 남아 있습니다.");
  }
}

async function listExactVersions(
  input: DeleteS3ObjectVersionsInput,
): Promise<ObjectIdentifier[]> {
  const objects: ObjectIdentifier[] = [];
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;
  do {
    const response = await input.client.send(new ListObjectVersionsCommand({
      Bucket: input.bucket,
      Prefix: input.objectKey,
      ...(input.expectedBucketOwner
        ? { ExpectedBucketOwner: input.expectedBucketOwner }
        : {}),
      ...(keyMarker ? { KeyMarker: keyMarker } : {}),
      ...(versionIdMarker ? { VersionIdMarker: versionIdMarker } : {}),
    }));
    for (const item of [...(response.Versions ?? []), ...(response.DeleteMarkers ?? [])]) {
      if (item.Key !== input.objectKey || !item.VersionId) continue;
      objects.push({ Key: input.objectKey, VersionId: item.VersionId });
    }
    if (!response.IsTruncated) break;
    if (!response.NextKeyMarker) {
      throw new Error("S3 객체 버전 pagination 응답이 올바르지 않습니다.");
    }
    keyMarker = response.NextKeyMarker;
    versionIdMarker = response.NextVersionIdMarker;
  } while (true);
  return objects;
}
