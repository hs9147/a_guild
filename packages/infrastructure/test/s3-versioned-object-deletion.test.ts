import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectVersionsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";

import { deleteS3ObjectVersions } from "../src/index.js";

describe("deleteS3ObjectVersions", () => {
  it("removes exact object versions and delete markers without deleting prefix neighbors", async () => {
    let listed = 0;
    let deleted: DeleteObjectsCommand | undefined;
    const client = {
      async send(command: unknown) {
        if (command instanceof ListObjectVersionsCommand) {
          listed += 1;
          return listed === 1
            ? {
                DeleteMarkers: [{ Key: "source/item", VersionId: "marker-1" }],
                Versions: [
                  { Key: "source/item", VersionId: "version-1" },
                  { Key: "source/item-extra", VersionId: "neighbor" },
                ],
              }
            : {};
        }
        if (command instanceof DeleteObjectsCommand) {
          deleted = command;
          return {};
        }
        throw new Error("unexpected command");
      },
    } as unknown as S3Client;

    await deleteS3ObjectVersions({
      bucket: "vault",
      client,
      expectedBucketOwner: "123456789012",
      objectKey: "source/item",
    });

    expect(deleted?.input).toMatchObject({
      Bucket: "vault",
      Delete: {
        Objects: [
          { Key: "source/item", VersionId: "version-1" },
          { Key: "source/item", VersionId: "marker-1" },
        ],
      },
      ExpectedBucketOwner: "123456789012",
    });
  });

  it("falls back to DeleteObject for a non-versioned bucket and verifies absence", async () => {
    const commands: unknown[] = [];
    const client = {
      async send(command: unknown) {
        commands.push(command);
        return {};
      },
    } as unknown as S3Client;

    await deleteS3ObjectVersions({
      bucket: "plain",
      client,
      objectKey: "item",
    });

    expect(commands.map((command) => command.constructor)).toEqual([
      ListObjectVersionsCommand,
      DeleteObjectCommand,
      ListObjectVersionsCommand,
      ListObjectVersionsCommand,
    ]);
  });
});
