import type { MonitoringProviderBillingFetchConfigurationResponse } from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  DomainValidationError,
  MonitoringProviderBillingFetchConfigurationService,
} from "../src/index.js";

describe("MonitoringProviderBillingFetchConfigurationService", () => {
  it("creates, lists, updates, and clears secret references", async () => {
    let record: MonitoringProviderBillingFetchConfigurationResponse | null = null;
    let now = new Date("2026-08-09T00:00:00.000Z");
    const repository = {
      createConfiguration: vi.fn(async (candidate) => {
        record = structuredClone(candidate);
      }),
      findAllConfigurations: vi.fn(async () =>
        record ? [structuredClone(record)] : [],
      ),
      findConfigurationById: vi.fn(async () =>
        record ? structuredClone(record) : null,
      ),
      findRuns: vi.fn(async () => []),
      updateConfiguration: vi.fn(async (candidate) => {
        record = structuredClone(candidate);
      }),
    };
    const service = new MonitoringProviderBillingFetchConfigurationService(
      repository,
      {
        clock: { now: () => now },
        ids: { next: () => "billing-fetch-configuration-1" },
      },
    );

    const created = await service.create(
      " workspace-1 ",
      " owner-1 ",
      {
        authSecretReference: "env:PROVIDER_BILLING_TOKEN",
        endpointUrl: "https://billing.example/v1/export",
        provider: " provider-1 ",
      },
    );
    expect(created).toMatchObject({
      authSecretReference: "env:PROVIDER_BILLING_TOKEN",
      enabled: true,
      id: "billing-fetch-configuration-1",
      intervalMs: 86_400_000,
      lookbackMs: 86_400_000,
      provider: "provider-1",
      workspaceId: "workspace-1",
    });
    await expect(service.list("workspace-1")).resolves.toEqual([created]);

    now = new Date("2026-08-09T01:00:00.000Z");
    const updated = await service.update(
      "workspace-1",
      created.id,
      "admin-1",
      { authSecretReference: null, enabled: false, intervalMs: 3_600_000 },
    );
    expect(updated).not.toHaveProperty("authSecretReference");
    expect(updated).toMatchObject({
      createdBySubject: "owner-1",
      enabled: false,
      intervalMs: 3_600_000,
      updatedAt: "2026-08-09T01:00:00.000Z",
      updatedBySubject: "admin-1",
    });
  });

  it("rejects unsafe endpoints, secret values, and schedule bounds", async () => {
    const service = new MonitoringProviderBillingFetchConfigurationService(
      {
        createConfiguration: vi.fn(),
        findAllConfigurations: vi.fn(),
        findConfigurationById: vi.fn(),
        findRuns: vi.fn(),
        updateConfiguration: vi.fn(),
      },
      {
        clock: { now: () => new Date("2026-08-09T00:00:00.000Z") },
        ids: { next: () => "configuration-1" },
      },
    );

    await expect(
      service.create("workspace-1", "owner-1", {
        authSecretReference: "raw-secret-without-scheme",
        endpointUrl: "https://billing.example/v1/export",
        provider: "provider-1",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      service.create("workspace-1", "owner-1", {
        endpointUrl: "https://user:secret@billing.example/v1/export",
        provider: "provider-1",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      service.create("workspace-1", "owner-1", {
        endpointUrl: "https://billing.example/v1/export?token=raw-secret",
        provider: "provider-1",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      service.create("workspace-1", "owner-1", {
        endpointUrl: "https://billing.example/v1/export",
        intervalMs: 1_000,
        provider: "provider-1",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      service.update("workspace-1", "configuration-1", "owner-1", {}),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});
