import { describe, expect, it, vi } from "vitest";

import {
  DomainValidationError,
  MonitoringRunQueryService,
} from "../src/index.js";

describe("MonitoringRunQueryService", () => {
  it("applies a 24-hour window and bounded default limit", async () => {
    const findAll = vi.fn(async () => []);
    const service = new MonitoringRunQueryService(
      {
        findAll,
        summarize: vi.fn(),
      },
      {
        now: () => new Date("2026-07-29T12:00:00.000Z"),
      },
    );

    await service.list({
      provider: " provider-1 ",
      workspaceId: " workspace-1 ",
    });

    expect(findAll).toHaveBeenCalledWith({
      from: "2026-07-28T12:00:00.000Z",
      limit: 50,
      provider: "provider-1",
      to: "2026-07-29T12:00:00.000Z",
      workspaceId: "workspace-1",
    });
  });

  it("returns repository metrics with the normalized period", async () => {
    const summarize = vi.fn(async () => ({
      averageDurationMs: 1_500,
      matchesReceived: 7,
      providerCalls: {
        averageDurationMs: 900,
        billing: {
          confirmedCosts: [
            {
              amountMicros: "4000",
              billableUnits: 2,
              currency: "KRW",
            },
          ],
          statusCounts: {
            billed: 2,
            notBilled: 0,
            unreconciled: 1,
          },
        },
        costEstimates: [
          {
            amountMicros: "4500",
            currency: "KRW",
            pricingVersion: "2026-07-contract",
            requestedUnits: 3,
            status: "succeeded" as const,
          },
        ],
        requestedUnits: 3,
        statusCounts: {
          failed: 1,
          started: 0,
          succeeded: 2,
        },
        total: 3,
        unpricedRequestedUnits: 0,
      },
      recorded: 5,
      statusCounts: {
        completed: 2,
        failed: 1,
        running: 0,
        skipped: 1,
      },
      total: 4,
    }));
    const service = new MonitoringRunQueryService(
      {
        findAll: vi.fn(),
        summarize,
      },
      {
        now: () => new Date("2026-07-29T12:00:00.000Z"),
      },
    );

    const result = await service.summarize({
      from: "2026-07-29T00:00:00Z",
      to: "2026-07-29T06:00:00Z",
      workId: " work-1 ",
      workspaceId: "workspace-1",
    });

    expect(summarize).toHaveBeenCalledWith({
      from: "2026-07-29T00:00:00.000Z",
      to: "2026-07-29T06:00:00.000Z",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    expect(result).toEqual({
      averageDurationMs: 1_500,
      matchesReceived: 7,
      period: {
        from: "2026-07-29T00:00:00.000Z",
        to: "2026-07-29T06:00:00.000Z",
      },
      providerCalls: {
        averageDurationMs: 900,
        billing: {
          confirmedCosts: [
            {
              amountMicros: "4000",
              billableUnits: 2,
              currency: "KRW",
            },
          ],
          statusCounts: {
            billed: 2,
            notBilled: 0,
            unreconciled: 1,
          },
        },
        costEstimates: [
          {
            amountMicros: "4500",
            currency: "KRW",
            pricingVersion: "2026-07-contract",
            requestedUnits: 3,
            status: "succeeded",
          },
        ],
        requestedUnits: 3,
        statusCounts: {
          failed: 1,
          started: 0,
          succeeded: 2,
        },
        total: 3,
        unpricedRequestedUnits: 0,
      },
      recorded: 5,
      statusCounts: {
        completed: 2,
        failed: 1,
        running: 0,
        skipped: 1,
      },
      total: 4,
    });
  });

  it("rejects inverted periods and unbounded limits", async () => {
    const service = new MonitoringRunQueryService(
      {
        findAll: vi.fn(),
        summarize: vi.fn(),
      },
      {
        now: () => new Date("2026-07-29T12:00:00.000Z"),
      },
    );

    await expect(
      service.list({
        from: "2026-07-29T12:00:00Z",
        to: "2026-07-29T00:00:00Z",
        workspaceId: "workspace-1",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      service.list({
        limit: 201,
        workspaceId: "workspace-1",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});
