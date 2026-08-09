import { createHash } from "node:crypto";

import {
  DeleteObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";

import {
  HttpJsonMonitoringProviderBillingExportProvider,
  InMemoryMonitoringProviderBillingSourceStore,
  S3MonitoringProviderBillingSourceStore,
} from "../src/index.js";

const request = {
  periodEndedAt: "2026-08-08T23:59:59.999Z",
  periodStartedAt: "2026-08-08T00:00:00.000Z",
  workspaceId: "workspace-1",
};

function providerResponse() {
  return {
    periodEndedAt: request.periodEndedAt,
    periodStartedAt: request.periodStartedAt,
    rows: [
      {
        amountMicros: "1000",
        billableUnits: 1,
        currency: "KRW",
        providerReference: "line-1",
        providerRequestId: "request-1",
      },
    ],
    source: {
      contentBase64: Buffer.from("invoice,line\n1,1000\n").toString("base64"),
      contentType: "text/csv",
      reference: "invoice-2026-08.csv",
    },
  };
}

describe("HttpJsonMonitoringProviderBillingExportProvider", () => {
  it("posts an authenticated period request and decodes the bounded source", async () => {
    const fetchImplementation = vi.fn(async () =>
      new Response(JSON.stringify(providerResponse()), {
        headers: { "content-type": "application/json; charset=utf-8" },
        status: 200,
      }),
    );
    const provider = new HttpJsonMonitoringProviderBillingExportProvider(
      " provider-1 ",
      "https://billing-adapter.example/v1/export",
      { authToken: "secret-token", fetchImplementation },
    );

    await expect(provider.fetch(request)).resolves.toMatchObject({
      periodEndedAt: request.periodEndedAt,
      periodStartedAt: request.periodStartedAt,
      rows: [{ providerRequestId: "request-1" }],
      sourceBytes: Uint8Array.from(Buffer.from("invoice,line\n1,1000\n")),
      sourceContentType: "text/csv",
      sourceReference: "invoice-2026-08.csv",
    });
    expect(provider.providerId).toBe("provider-1");
    expect(fetchImplementation).toHaveBeenCalledWith(
      new URL("https://billing-adapter.example/v1/export"),
      expect.objectContaining({
        body: JSON.stringify(request),
        headers: expect.objectContaining({
          authorization: "Bearer secret-token",
          "content-type": "application/json",
        }),
        method: "POST",
        redirect: "error",
      }),
    );
  });

  it("rejects provider errors and invalid source without exposing bodies", async () => {
    const rejected = new HttpJsonMonitoringProviderBillingExportProvider(
      "provider-1",
      "https://billing-adapter.example/v1/export",
      {
        fetchImplementation: vi.fn(async () =>
          new Response("private error body", { status: 503 }),
        ),
      },
    );
    await expect(rejected.fetch(request)).rejects.toMatchObject({
      code: "provider_rejected",
      message: expect.not.stringContaining("private error body"),
    });

    const invalid = new HttpJsonMonitoringProviderBillingExportProvider(
      "provider-1",
      "https://billing-adapter.example/v1/export",
      {
        fetchImplementation: vi.fn(async () =>
          new Response(
            JSON.stringify({
              ...providerResponse(),
              source: {
                ...providerResponse().source,
                contentBase64: "not base64",
              },
            }),
            { headers: { "content-type": "application/json" } },
          ),
        ),
      },
    );
    await expect(invalid.fetch(request)).rejects.toMatchObject({
      code: "invalid_provider_response",
    });
  });
});

describe("MonitoringProviderBillingSourceStore", () => {
  it("uses a deterministic memory key and returns defensive copies", async () => {
    const store = new InMemoryMonitoringProviderBillingSourceStore();
    const bytes = Uint8Array.from([1, 2, 3]);
    const key = await store.store({
      bytes,
      contentType: "text/csv",
      provider: "provider/1",
      sha256: "a".repeat(64),
      sourceReference: "invoice.csv",
      workspaceId: "workspace 1",
    });
    bytes[0] = 9;

    expect(key).toBe(
      `monitoring-billing-sources/workspace%201/provider%2F1/${"a".repeat(64)}.source`,
    );
    expect(store.read(key)).toEqual({
      bytes: Uint8Array.from([1, 2, 3]),
      contentType: "text/csv",
      sourceReference: "invoice.csv",
    });
  });

  it("stores encrypted S3 bytes with a checksum-bound deterministic key", async () => {
    const bytes = Uint8Array.from(Buffer.from("billing-source"));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    let command: PutObjectCommand | undefined;
    let deleteCommand: DeleteObjectCommand | undefined;
    const client = {
      send: async (candidate: DeleteObjectCommand | PutObjectCommand) => {
        if (candidate instanceof DeleteObjectCommand) {
          deleteCommand = candidate;
          return {};
        }
        command = candidate as PutObjectCommand;
        return {
          ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
        };
      },
    } as unknown as S3Client;
    const store = new S3MonitoringProviderBillingSourceStore(
      "billing-source-vault",
      { client, expectedBucketOwner: "123456789012", kmsKeyId: "kms-key" },
    );

    const key = await store.store({
      bytes,
      contentType: "text/csv",
      provider: "provider-1",
      sha256,
      sourceReference: "invoice.csv",
      workspaceId: "workspace-1",
    });

    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command?.input).toMatchObject({
      Body: bytes,
      Bucket: "billing-source-vault",
      ChecksumAlgorithm: "SHA256",
      ChecksumSHA256: Buffer.from(sha256, "hex").toString("base64"),
      ContentType: "text/csv",
      ExpectedBucketOwner: "123456789012",
      Key: key,
      SSEKMSKeyId: "kms-key",
      ServerSideEncryption: "aws:kms",
    });
    await store.deleteObject(key);
    expect(deleteCommand).toBeInstanceOf(DeleteObjectCommand);
    expect(deleteCommand?.input).toMatchObject({
      Bucket: "billing-source-vault",
      ExpectedBucketOwner: "123456789012",
      Key: key,
    });
  });
});
