import { describe, expect, it, vi } from "vitest";

import {
  DetectionProviderCallError,
  DomainValidationError,
  MeteredDetectionProvider,
  type MonitoringProviderCallRecord,
} from "../src/index.js";

describe("MeteredDetectionProvider", () => {
  it("records a requested unit before calling the provider and completes it", async () => {
    const records = new Map<string, MonitoringProviderCallRecord>();
    const start = vi.fn(async (call: MonitoringProviderCallRecord) => {
      records.set(call.id, structuredClone(call));
    });
    const finish = vi.fn(async (
      workspaceId: string,
      callId: string,
      input: {
        errorCode?: string;
        finishedAt: string;
        status: "failed" | "succeeded";
        updatedAt: string;
      },
    ) => {
      const existing = records.get(callId)!;
      const completed = {
        ...existing,
        ...input,
        workspaceId,
      };
      records.set(callId, completed);
      return completed;
    });
    const search = vi.fn(async (_asset, context) => {
      context?.onProviderRequestId?.(" provider-request-42 ");
      return [
        {
          matchType: "exact" as const,
          sourceUrl: "https://example.test/copy",
        },
      ];
    });
    const provider = new MeteredDetectionProvider(
      {
        id: "provider-1",
        search,
        supports: () => true,
      },
      { finish, start },
      dependencies(),
      {
        pricing: {
          currency: " krw ",
          pricingVersion: " 2026-07-contract ",
          unitPriceMicros: 1_500,
        },
        requestedUnits: 1,
        unitType: "image_web_detection",
      },
    );

    await expect(
      provider.search(
        {
          body: emptyBody(),
          contentType: "image/webp",
        },
        {
          monitoringRunId: "run-1",
          workId: "work-1",
          workspaceId: "workspace-1",
        },
      ),
    ).resolves.toHaveLength(1);

    expect(start).toHaveBeenCalledWith({
      currency: "KRW",
      id: "call-1",
      monitoringRunId: "run-1",
      pricingVersion: "2026-07-contract",
      provider: "provider-1",
      requestedUnits: 1,
      startedAt: "2026-07-29T00:00:00.000Z",
      status: "started",
      unitType: "image_web_detection",
      unitPriceMicros: 1_500,
      updatedAt: "2026-07-29T00:00:00.000Z",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    expect(search).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledWith(
      "workspace-1",
      "call-1",
      {
        finishedAt: "2026-07-29T00:00:01.000Z",
        providerRequestId: "provider-request-42",
        status: "succeeded",
        updatedAt: "2026-07-29T00:00:01.000Z",
      },
    );
  });

  it("records a bounded failure without swallowing the provider error", async () => {
    const failure = new DetectionProviderCallError(
      "provider unavailable",
      { providerRequestId: "failed-request-7" },
    );
    const finish = vi.fn(async (
      _workspaceId: string,
      _callId: string,
      input,
    ) => ({
      errorCode: input.errorCode,
      finishedAt: input.finishedAt,
      id: "call-1",
      monitoringRunId: "run-1",
      provider: "provider-1",
      requestedUnits: 1,
      startedAt: "2026-07-29T00:00:00.000Z",
      status: input.status,
      unitType: "image_web_detection",
      updatedAt: input.updatedAt,
      workId: "work-1",
      workspaceId: "workspace-1",
    }));
    const provider = new MeteredDetectionProvider(
      {
        id: "provider-1",
        search: vi.fn(async () => {
          throw failure;
        }),
        supports: () => true,
      },
      {
        finish,
        start: vi.fn(async () => undefined),
      },
      dependencies(),
      {
        requestedUnits: 1,
        unitType: "image_web_detection",
      },
    );

    await expect(
      provider.search(
        {
          body: emptyBody(),
          contentType: "image/webp",
        },
        {
          monitoringRunId: "run-1",
          workId: "work-1",
          workspaceId: "workspace-1",
        },
      ),
    ).rejects.toBe(failure);
    expect(finish).toHaveBeenCalledWith(
      "workspace-1",
      "call-1",
      {
        errorCode: "provider_call_failed",
        finishedAt: "2026-07-29T00:00:01.000Z",
        providerRequestId: "failed-request-7",
        status: "failed",
        updatedAt: "2026-07-29T00:00:01.000Z",
      },
    );
  });

  it("requires a run context before writing or calling the provider", async () => {
    const start = vi.fn();
    const search = vi.fn();
    const provider = new MeteredDetectionProvider(
      {
        id: "provider-1",
        search,
        supports: () => true,
      },
      {
        finish: vi.fn(),
        start,
      },
      dependencies(),
      {
        requestedUnits: 1,
        unitType: "image_web_detection",
      },
    );

    await expect(
      provider.search({
        body: emptyBody(),
        contentType: "image/webp",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(start).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
  });

  it("rejects invalid pricing snapshots before recording usage", () => {
    expect(
      () =>
        new MeteredDetectionProvider(
          {
            id: "provider-1",
            search: vi.fn(),
            supports: () => true,
          },
          {
            finish: vi.fn(),
            start: vi.fn(),
          },
          dependencies(),
          {
            pricing: {
              currency: "WON",
              pricingVersion: "2026-07",
              unitPriceMicros: -1,
            },
            requestedUnits: 1,
            unitType: "image_web_detection",
          },
        ),
    ).toThrow(DomainValidationError);
  });
});

function dependencies() {
  const timestamps = [
    new Date("2026-07-29T00:00:00.000Z"),
    new Date("2026-07-29T00:00:01.000Z"),
  ];

  return {
    clock: {
      now: () => timestamps.shift() ?? timestamps[0]!,
    },
    ids: {
      next: () => "call-1",
    },
  };
}

async function* emptyBody(): AsyncIterable<Uint8Array> {
  yield Uint8Array.from([]);
}
