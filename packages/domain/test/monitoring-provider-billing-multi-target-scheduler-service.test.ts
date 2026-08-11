import type { MonitoringProviderBillingFetchConfigurationResponse } from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  MonitoringProviderBillingFetchError,
  MonitoringProviderBillingMultiTargetSchedulerService,
} from "../src/index.js";

const configurations: MonitoringProviderBillingFetchConfigurationResponse[] = [
  configuration("configuration-1", "workspace-1", "provider-1", 86_400_000),
  configuration("configuration-2", "workspace-2", "provider-2", 3_600_000),
];

describe("MonitoringProviderBillingMultiTargetSchedulerService", () => {
  it("claims deterministic periods and persists success and redacted failure", async () => {
    const claimRun = vi.fn(async (input) => ({
      acquired: true as const,
      run: {
        attemptCount: 1,
        configurationId: input.configuration.id,
        id: input.id,
        periodEndedAt: input.periodEndedAt,
        periodStartedAt: input.periodStartedAt,
        provider: input.configuration.provider,
        startedAt: input.startedAt,
        status: "running" as const,
        updatedAt: input.startedAt,
        workspaceId: input.configuration.workspaceId,
      },
    }));
    const completeRun = vi.fn(async () => ({} as never));
    const failRun = vi.fn(async () => ({} as never));
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ billingImportId: "import-1" })
      .mockRejectedValueOnce(
        new MonitoringProviderBillingFetchError(
          "provider_rejected",
          "private provider body",
        ),
      );
    let sequence = 0;
    const service = new MonitoringProviderBillingMultiTargetSchedulerService(
      {
        claimRun,
        completeRun,
        failRun,
        findEnabledConfigurations: async () => configurations,
      },
      { execute },
      {
        clock: { now: () => new Date("2026-08-09T12:34:56.000Z") },
        ids: { next: () => `run-${++sequence}` },
      },
    );

    await expect(service.tick()).resolves.toEqual({
      candidates: 2,
      claimed: 2,
      failed: 1,
      skipped: 0,
      succeeded: 1,
      timestamp: "2026-08-09T12:34:56.000Z",
    });
    expect(claimRun).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        periodEndedAt: "2026-08-08T23:59:59.999Z",
        periodStartedAt: "2026-08-08T00:00:00.000Z",
      }),
    );
    expect(claimRun).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        periodEndedAt: "2026-08-09T11:59:59.999Z",
        periodStartedAt: "2026-08-09T10:00:00.000Z",
      }),
    );
    expect(completeRun).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptCount: 1,
        billingImportId: "import-1",
        runId: "run-1",
      }),
    );
    expect(failRun).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptCount: 1,
        errorCode: "provider_rejected",
        runId: "run-2",
      }),
    );
  });

  it("continues after a claim failure and skips an existing period", async () => {
    const claimRun = vi
      .fn()
      .mockRejectedValueOnce(new Error("database unavailable"))
      .mockResolvedValueOnce({
        acquired: false,
        reason: "already_finished",
        run: {
          attemptCount: 1,
          configurationId: "configuration-2",
          id: "existing-run",
          periodEndedAt: "2026-08-09T11:59:59.999Z",
          periodStartedAt: "2026-08-09T10:00:00.000Z",
          provider: "provider-2",
          startedAt: "2026-08-09T12:00:00.000Z",
          status: "succeeded",
          updatedAt: "2026-08-09T12:00:00.000Z",
          workspaceId: "workspace-2",
        },
      });
    const execute = vi.fn();
    const findEnabledConfigurations = vi
      .fn()
      .mockResolvedValueOnce(configurations)
      .mockResolvedValueOnce([]);
    const service = new MonitoringProviderBillingMultiTargetSchedulerService(
      {
        claimRun,
        completeRun: vi.fn(),
        failRun: vi.fn(),
        findEnabledConfigurations,
      },
      { execute },
      {
        clock: { now: () => new Date("2026-08-09T12:34:56.000Z") },
        ids: { next: () => "run-id" },
      },
    );

    await expect(service.tick()).resolves.toMatchObject({
      candidates: 2,
      claimed: 0,
      failed: 1,
      skipped: 1,
      succeeded: 0,
    });
    expect(execute).not.toHaveBeenCalled();
    await expect(service.tick()).resolves.toMatchObject({ candidates: 0 });
    expect(findEnabledConfigurations).toHaveBeenNthCalledWith(2, 100, {
      configurationId: "configuration-2",
      workspaceId: "workspace-2",
    });
  });
});

function configuration(
  id: string,
  workspaceId: string,
  provider: string,
  intervalMs: number,
): MonitoringProviderBillingFetchConfigurationResponse {
  return {
    createdAt: "2026-08-01T00:00:00.000Z",
    createdBySubject: "owner",
    enabled: true,
    endpointUrl: `https://${provider}.example/v1/export`,
    id,
    intervalMs,
    lookbackMs: intervalMs === 3_600_000 ? 7_200_000 : intervalMs,
    provider,
    updatedAt: "2026-08-01T00:00:00.000Z",
    updatedBySubject: "owner",
    workspaceId,
  };
}
