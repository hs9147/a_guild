import { createHash } from "node:crypto";

import {
  DeleteObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import {
  MonitoringProviderBillingImportService,
  WorkspaceService,
} from "@artist-guild/domain";

import {
  ConfiguredMonitoringProviderBillingFetchTargetExecutor,
  EnvironmentMonitoringProviderBillingSecretResolver,
  HttpJsonMonitoringProviderBillingExportProvider,
  InMemoryMonitoringProviderBillingFetchRepository,
  InMemoryMonitoringProviderBillingImportRepository,
  InMemoryMonitoringProviderBillingRepository,
  InMemoryMonitoringProviderBillingSourceRepository,
  InMemoryMonitoringProviderBillingSourceStore,
  InMemoryMonitoringProviderCallRepository,
  InMemoryWorkspaceRepository,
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

describe("ConfiguredMonitoringProviderBillingFetchTargetExecutor", () => {
  it("resolves an environment secret and executes only an allowed endpoint", async () => {
    let sequence = 0;
    const dependencies = {
      clock: { now: () => new Date("2026-08-09T00:00:00.000Z") },
      ids: { next: () => `configured-fetch-${++sequence}` },
    };
    const workspaces = new InMemoryWorkspaceRepository();
    const workspace = await new WorkspaceService(
      workspaces,
      dependencies,
    ).create({
      name: "Configured billing fetch",
      partyRef: "test-party-billing",
      subject: "owner-1",
    });
    const fetchImplementation = vi.fn(async () =>
      new Response(JSON.stringify({
        ...providerResponse(),
        periodEndedAt: request.periodEndedAt,
        periodStartedAt: request.periodStartedAt,
      }), {
        headers: { "content-type": "application/json" },
      }),
    );
    const sourceStore = new InMemoryMonitoringProviderBillingSourceStore();
    const executor =
      new ConfiguredMonitoringProviderBillingFetchTargetExecutor(
        new MonitoringProviderBillingImportService(
          new InMemoryMonitoringProviderCallRepository(),
          new InMemoryMonitoringProviderBillingRepository(),
          new InMemoryMonitoringProviderBillingImportRepository(),
          dependencies,
        ),
        sourceStore,
        new InMemoryMonitoringProviderBillingSourceRepository(),
        workspaces,
        dependencies,
        new EnvironmentMonitoringProviderBillingSecretResolver({
          PROVIDER_BILLING_TOKEN: "resolved-token",
        }),
        {
          allowedEndpointHosts: ["billing-adapter.example"],
          fetchImplementation,
          requireAuthToken: true,
          requireEndpointAllowlist: true,
          requireHttps: true,
        },
      );

    await expect(
      executor.execute({
        configuration: {
          authSecretReference: "env:PROVIDER_BILLING_TOKEN",
          createdAt: "2026-08-01T00:00:00.000Z",
          createdBySubject: "owner-1",
          enabled: true,
          endpointUrl: "https://billing-adapter.example/v1/export",
          id: "configuration-1",
          intervalMs: 86_400_000,
          lookbackMs: 86_400_000,
          provider: "provider-1",
          updatedAt: "2026-08-01T00:00:00.000Z",
          updatedBySubject: "owner-1",
          workspaceId: workspace.id,
        },
        periodEndedAt: request.periodEndedAt,
        periodStartedAt: request.periodStartedAt,
      }),
    ).resolves.toEqual({ billingImportId: "configured-fetch-2" });
    expect(fetchImplementation).toHaveBeenCalledWith(
      new URL("https://billing-adapter.example/v1/export"),
      expect.objectContaining({
        headers: expect.objectContaining({
          authorization: "Bearer resolved-token",
        }),
      }),
    );
  });

  it("fails closed for missing endpoint allowlists and unavailable secrets", async () => {
    const minimal = {
      importExport: vi.fn(),
    } as unknown as MonitoringProviderBillingImportService;
    expect(
      () =>
        new ConfiguredMonitoringProviderBillingFetchTargetExecutor(
          minimal,
          { store: vi.fn() },
          { save: vi.fn() },
          { findById: vi.fn() },
          { clock: { now: () => new Date() } },
          new EnvironmentMonitoringProviderBillingSecretResolver({}),
          { requireEndpointAllowlist: true },
        ),
    ).toThrow("endpoint host 허용 목록");
    await expect(
      new EnvironmentMonitoringProviderBillingSecretResolver({}).resolve(
        "env:MISSING_TOKEN",
      ),
    ).rejects.toMatchObject({ code: "secret_unavailable" });
    const restricted =
      new ConfiguredMonitoringProviderBillingFetchTargetExecutor(
        minimal,
        { store: vi.fn() },
        { save: vi.fn() },
        { findById: vi.fn() },
        { clock: { now: () => new Date() } },
        new EnvironmentMonitoringProviderBillingSecretResolver({}),
        {
          allowedEndpointHosts: ["allowed.example"],
          requireEndpointAllowlist: true,
          requireHttps: true,
        },
      );
    await expect(
      restricted.execute({
        configuration: {
          createdAt: "2026-08-01T00:00:00.000Z",
          createdBySubject: "owner",
          enabled: true,
          endpointUrl: "https://blocked.example/v1/export",
          id: "configuration-blocked",
          intervalMs: 86_400_000,
          lookbackMs: 86_400_000,
          provider: "provider-blocked",
          updatedAt: "2026-08-01T00:00:00.000Z",
          updatedBySubject: "owner",
          workspaceId: "workspace-1",
        },
        periodEndedAt: request.periodEndedAt,
        periodStartedAt: request.periodStartedAt,
      }),
    ).rejects.toMatchObject({ code: "provider_endpoint_not_allowed" });
    await expect(
      restricted.execute({
        configuration: {
          createdAt: "2026-08-01T00:00:00.000Z",
          createdBySubject: "owner",
          enabled: true,
          endpointUrl:
            "https://allowed.example/v1/export?token=raw-secret",
          id: "configuration-query-secret",
          intervalMs: 86_400_000,
          lookbackMs: 86_400_000,
          provider: "provider-query-secret",
          updatedAt: "2026-08-01T00:00:00.000Z",
          updatedBySubject: "owner",
          workspaceId: "workspace-1",
        },
        periodEndedAt: request.periodEndedAt,
        periodStartedAt: request.periodStartedAt,
      }),
    ).rejects.toMatchObject({ code: "provider_endpoint_invalid" });
  });
});

describe("InMemoryMonitoringProviderBillingFetchRepository", () => {
  it("claims one run per period and preserves the last failure across retry", async () => {
    const repository = new InMemoryMonitoringProviderBillingFetchRepository();
    const configuration = {
      createdAt: "2026-08-01T00:00:00.000Z",
      createdBySubject: "owner-1",
      enabled: true,
      endpointUrl: "https://billing.example/v1/export",
      id: "configuration-1",
      intervalMs: 86_400_000,
      lookbackMs: 86_400_000,
      provider: "provider-1",
      updatedAt: "2026-08-01T00:00:00.000Z",
      updatedBySubject: "owner-1",
      workspaceId: "workspace-1",
    };
    await repository.createConfiguration(configuration);
    const claimInput = {
      configuration,
      id: "run-1",
      periodEndedAt: "2026-08-08T23:59:59.999Z",
      periodStartedAt: "2026-08-08T00:00:00.000Z",
      reclaimBefore: "2026-08-09T11:55:00.000Z",
      retryBefore: "2026-08-09T11:45:00.000Z",
      startedAt: "2026-08-09T12:00:00.000Z",
    };
    const first = await repository.claimRun(claimInput);
    expect(first).toMatchObject({ acquired: true, run: { attemptCount: 1 } });
    await repository.failRun({
      attemptCount: 1,
      errorCode: "provider_rejected",
      failedAt: "2026-08-09T12:00:01.000Z",
      runId: "run-1",
      workspaceId: "workspace-1",
    });
    await expect(
      repository.claimRun({
        ...claimInput,
        id: "run-2",
        retryBefore: "2026-08-09T12:00:00.000Z",
        startedAt: "2026-08-09T12:00:30.000Z",
      }),
    ).resolves.toMatchObject({ acquired: false, reason: "retry_delayed" });
    const retried = await repository.claimRun({
      ...claimInput,
      id: "run-3",
      retryBefore: "2026-08-09T12:00:01.000Z",
      startedAt: "2026-08-09T12:15:01.000Z",
    });
    expect(retried).toMatchObject({
      acquired: true,
      run: {
        attemptCount: 2,
        lastFailureCode: "provider_rejected",
      },
    });
    await expect(
      repository.failRun({
        attemptCount: 1,
        errorCode: "stale_attempt",
        failedAt: "2026-08-09T12:15:01.500Z",
        runId: "run-1",
        workspaceId: "workspace-1",
      }),
    ).rejects.toThrow("running 청구 fetch 실행을 실패 처리할 수 없습니다.");
    await repository.completeRun({
      attemptCount: 2,
      billingImportId: "import-1",
      finishedAt: "2026-08-09T12:15:02.000Z",
      runId: "run-1",
      workspaceId: "workspace-1",
    });
    await expect(repository.claimRun(claimInput)).resolves.toMatchObject({
      acquired: false,
      reason: "already_finished",
    });
    await repository.updateConfiguration({
      ...configuration,
      endpointUrl: "https://billing.example/v2/export",
      updatedAt: "2026-08-09T12:16:00.000Z",
      updatedBySubject: "admin-1",
    });
    await expect(
      repository.claimRun({
        ...claimInput,
        id: "run-stale-configuration",
        periodEndedAt: "2026-08-09T23:59:59.999Z",
        periodStartedAt: "2026-08-09T00:00:00.000Z",
      }),
    ).resolves.toEqual({
      acquired: false,
      reason: "configuration_changed",
    });
    const secondConfiguration = {
      ...configuration,
      id: "configuration-2",
      provider: "provider-2",
      workspaceId: "workspace-2",
    };
    await repository.createConfiguration(secondConfiguration);
    await expect(
      repository.findEnabledConfigurations(1, {
        configurationId: configuration.id,
        workspaceId: configuration.workspaceId,
      }),
    ).resolves.toEqual([secondConfiguration]);
  });
});
