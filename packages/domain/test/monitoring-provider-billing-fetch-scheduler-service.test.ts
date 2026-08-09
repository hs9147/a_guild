import { describe, expect, it, vi } from "vitest";

import {
  MonitoringProviderBillingFetchError,
  MonitoringProviderBillingFetchSchedulerService,
} from "../src/index.js";

describe("MonitoringProviderBillingFetchSchedulerService", () => {
  it("fetches the previous deterministic period once", async () => {
    const fetch = vi.fn(async () => ({
      created: true,
      import: { id: "import-1" },
      rows: [],
      sourceContentType: "text/csv",
      sourceObjectKey: "billing/source-1",
      sourceSizeBytes: 10,
    }));
    const service = new MonitoringProviderBillingFetchSchedulerService(
      { fetch, providerId: "provider-1" },
      " workspace-1 ",
      {
        clock: {
          now: () => new Date("2026-08-09T12:34:56.000Z"),
        },
      },
      { intervalMs: 86_400_000, lookbackMs: 86_400_000 },
    );

    await expect(service.tick()).resolves.toMatchObject({
      created: 1,
      failed: 0,
      importId: "import-1",
      periodEndedAt: "2026-08-08T23:59:59.999Z",
      periodStartedAt: "2026-08-08T00:00:00.000Z",
      provider: "provider-1",
      skipped: 0,
      workspaceId: "workspace-1",
    });
    expect(fetch).toHaveBeenCalledWith({
      periodEndedAt: "2026-08-08T23:59:59.999Z",
      periodStartedAt: "2026-08-08T00:00:00.000Z",
      workspaceId: "workspace-1",
    });
    await expect(service.tick()).resolves.toMatchObject({
      created: 0,
      failed: 0,
      skipped: 1,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("redacts failures and retries only after the configured delay", async () => {
    let now = new Date("2026-08-09T12:00:00.000Z");
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(
        new MonitoringProviderBillingFetchError(
          "provider_rejected",
          "secret response body",
        ),
      )
      .mockResolvedValueOnce({
        created: false,
        import: { id: "import-1" },
        rows: [],
        sourceContentType: "text/csv",
        sourceObjectKey: "billing/source-1",
        sourceSizeBytes: 10,
      });
    const service = new MonitoringProviderBillingFetchSchedulerService(
      { fetch, providerId: "provider-1" },
      "workspace-1",
      { clock: { now: () => now } },
      { failureRetryDelayMs: 60_000, intervalMs: 86_400_000 },
    );

    await expect(service.tick()).resolves.toMatchObject({
      failed: 1,
      failureCode: "provider_rejected",
      skipped: 0,
    });
    now = new Date("2026-08-09T12:00:30.000Z");
    await expect(service.tick()).resolves.toMatchObject({
      failed: 0,
      skipped: 1,
    });
    now = new Date("2026-08-09T12:01:00.000Z");
    await expect(service.tick()).resolves.toMatchObject({
      failed: 0,
      importId: "import-1",
      skipped: 0,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
