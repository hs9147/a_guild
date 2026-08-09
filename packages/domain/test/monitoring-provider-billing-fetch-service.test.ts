import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  DomainValidationError,
  MonitoringProviderBillingFetchService,
} from "../src/index.js";

const period = {
  periodEndedAt: "2026-08-08T23:59:59.999Z",
  periodStartedAt: "2026-08-08T00:00:00.000Z",
  workspaceId: "workspace-1",
};

describe("MonitoringProviderBillingFetchService", () => {
  it("hashes, imports, and archives the exact provider source", async () => {
    const sourceBytes = new TextEncoder().encode("invoice,line\n1,1000\n");
    const importExport = vi.fn(async () => ({
      created: true,
      record: {
        ambiguousRowCount: 0,
        id: "import-1",
        importedAt: "2026-08-09T00:00:00.000Z",
        importedBySubject:
          "system:monitoring-billing-fetch:provider-1",
        matchedRowCount: 0,
        normalizedSha256: "a".repeat(64),
        periodEndedAt: period.periodEndedAt,
        periodStartedAt: period.periodStartedAt,
        provider: "provider-1",
        rowCount: 1,
        sourceReference: "invoice-2026-08.csv",
        sourceSha256: createHash("sha256")
          .update(sourceBytes)
          .digest("hex"),
        unmatchedRowCount: 1,
        workspaceId: "workspace-1",
      },
      rows: [],
    }));
    const store = vi.fn(async () => "billing/source-object");
    const saveSource = vi.fn(async (record) => ({
      created: true,
      record,
    }));
    const fetch = vi.fn(async () => ({
      periodEndedAt: period.periodEndedAt,
      periodStartedAt: period.periodStartedAt,
      rows: [
        {
          amountMicros: "1000",
          billableUnits: 1,
          currency: "krw",
          providerReference: "invoice-line-1",
          providerRequestId: "provider-request-1",
        },
      ],
      sourceBytes,
      sourceContentType: " text/csv; charset=utf-8 ",
      sourceReference: " invoice-2026-08.csv ",
    }));
    const service = new MonitoringProviderBillingFetchService(
      { importExport },
      { fetch, providerId: "provider-1" },
      { store },
      { save: saveSource },
      { findById: async () => activeWorkspace() },
      {
        clock: { now: () => new Date("2026-08-09T00:00:00.000Z") },
      },
    );

    const result = await service.fetch({
      ...period,
      workspaceId: " workspace-1 ",
    });
    const sourceSha256 = createHash("sha256")
      .update(sourceBytes)
      .digest("hex");

    expect(fetch).toHaveBeenCalledWith(period);
    expect(importExport).toHaveBeenCalledWith(
      "workspace-1",
      "system:monitoring-billing-fetch:provider-1",
      expect.objectContaining({
        provider: "provider-1",
        sourceReference: "invoice-2026-08.csv",
        sourceSha256,
      }),
    );
    expect(store).toHaveBeenCalledWith({
      bytes: sourceBytes,
      contentType: "text/csv; charset=utf-8",
      provider: "provider-1",
      sha256: sourceSha256,
      sourceReference: "invoice-2026-08.csv",
      workspaceId: "workspace-1",
    });
    expect(saveSource).toHaveBeenCalledWith({
      archivedAt: "2026-08-09T00:00:00.000Z",
      contentType: "text/csv; charset=utf-8",
      importId: "import-1",
      objectKey: "billing/source-object",
      sha256: sourceSha256,
      sizeBytes: sourceBytes.byteLength,
      workspaceId: "workspace-1",
    });
    expect(result).toMatchObject({
      created: true,
      import: { id: "import-1" },
      sourceContentType: "text/csv; charset=utf-8",
      sourceObjectKey: "billing/source-object",
      sourceSizeBytes: sourceBytes.byteLength,
    });
  });

  it("rejects mismatched periods and oversized source objects", async () => {
    const provider = {
      fetch: vi.fn(async () => ({
        periodEndedAt: "2026-08-09T23:59:59.999Z",
        periodStartedAt: period.periodStartedAt,
        rows: [],
        sourceBytes: Uint8Array.from([1, 2]),
        sourceContentType: "text/csv",
        sourceReference: "invoice.csv",
      })),
      providerId: "provider-1",
    };
    const service = new MonitoringProviderBillingFetchService(
      { importExport: vi.fn() },
      provider,
      { store: vi.fn() },
      { save: vi.fn() },
      { findById: async () => activeWorkspace() },
      { clock: { now: () => new Date("2026-08-09T00:00:00.000Z") } },
      { maximumSourceBytes: 1 },
    );

    await expect(service.fetch(period)).rejects.toBeInstanceOf(
      DomainValidationError,
    );
    provider.fetch.mockResolvedValueOnce({
      periodEndedAt: period.periodEndedAt,
      periodStartedAt: period.periodStartedAt,
      rows: [],
      sourceBytes: Uint8Array.from([1, 2]),
      sourceContentType: "text/csv",
      sourceReference: "invoice.csv",
    });
    await expect(service.fetch(period)).rejects.toBeInstanceOf(
      DomainValidationError,
    );

    const inactiveFetch = vi.fn();
    const inactiveService = new MonitoringProviderBillingFetchService(
      { importExport: vi.fn() },
      { fetch: inactiveFetch, providerId: "provider-1" },
      { store: vi.fn() },
      { save: vi.fn() },
      {
        findById: async () => ({
          ...activeWorkspace(),
          status: "pending_deletion",
        }),
      },
      { clock: { now: () => new Date("2026-08-09T00:00:00.000Z") } },
    );
    await expect(inactiveService.fetch(period)).rejects.toMatchObject({
      code: "workspace_inactive",
    });
    expect(inactiveFetch).not.toHaveBeenCalled();
  });
});

function activeWorkspace() {
  return {
    createdAt: "2026-08-01T00:00:00.000Z",
    createdBySubject: "owner",
    id: "workspace-1",
    name: "Workspace",
    status: "active" as const,
    updatedAt: "2026-08-01T00:00:00.000Z",
  };
}
