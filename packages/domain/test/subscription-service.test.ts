import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  SubscriptionService,
  type SubscriptionRecord,
  type SubscriptionRepository,
} from "../src/index.js";

describe("SubscriptionService", () => {
  it("creates a Free entitlement and reports measured usage", async () => {
    const repository = new MemorySubscriptionRepository();
    repository.usage.workCount = 2;
    const service = new SubscriptionService(repository, dependencies);

    await expect(service.get("workspace-1", "owner-1")).resolves.toMatchObject({
      changedBySubject: "owner-1",
      limits: {
        maxMonthlyMonitoringRuns: 30,
        maxStorageBytes: 1_073_741_824,
        maxWorks: 3,
        minimumMonitoringIntervalMinutes: 1440,
      },
      plan: "free",
      usage: { workCount: 2 },
    });
  });

  it("enforces work and monitoring limits", async () => {
    const repository = new MemorySubscriptionRepository();
    repository.usage.workCount = 3;
    const service = new SubscriptionService(repository, dependencies);

    await expect(
      service.assertCanCreateWork("workspace-1", "owner-1"),
    ).rejects.toBeInstanceOf(DomainConflictError);
    await expect(
      service.assertMonitoringConfiguration("workspace-1", 60, "owner-1"),
    ).rejects.toBeInstanceOf(DomainConflictError);
  });

  it("applies signed provider snapshots once and preserves revisions", async () => {
    const repository = new MemorySubscriptionRepository();
    const service = new SubscriptionService(repository, dependencies);
    const payload = {
      eventId: "subscription-event-1",
      limits: {
        maxMonthlyMonitoringRuns: 500,
        maxStorageBytes: 10_737_418_240,
        maxWorks: 50,
        minimumMonitoringIntervalMinutes: 60,
      },
      occurredAt: "2026-08-20T00:01:00.000Z",
      plan: "pro" as const,
      providerCustomerId: "customer-1",
      providerSubscriptionId: "subscription-1",
      status: "active" as const,
      workspaceId: "workspace-1",
    };

    await expect(
      service.processProviderWebhook("billing-provider", payload, "a".repeat(64)),
    ).resolves.toMatchObject({
      outcome: "applied",
      subscription: { currentRevisionNumber: 2, plan: "pro" },
    });
    await expect(
      service.processProviderWebhook("billing-provider", payload, "a".repeat(64)),
    ).resolves.toMatchObject({ outcome: "duplicate" });
    await expect(service.listRevisions("workspace-1")).resolves.toMatchObject({
      items: [
        { revisionNumber: 1, source: "free_default" },
        {
          providerEventId: "subscription-event-1",
          revisionNumber: 2,
          source: "provider_webhook",
        },
      ],
    });
  });
});

const dependencies = {
  clock: { now: () => new Date("2026-08-20T00:00:00.000Z") },
  ids: { next: () => "unused" },
};

class MemorySubscriptionRepository implements SubscriptionRepository {
  record: SubscriptionRecord | null = null;
  revisions: import("../src/index.js").SubscriptionRevisionRecord[] = [];
  events = new Map<string, string>();
  usage = { monitoringRunsThisMonth: 0, storageBytes: 0, workCount: 0 };
  async applyProviderEvent(input: import("../src/index.js").ApplySubscriptionProviderEventInput) {
    const key = `${input.provider}:${input.eventId}`;
    if (this.events.has(key)) return { outcome: "duplicate" as const, record: this.record! };
    this.events.set(key, input.payloadSha256);
    const record: SubscriptionRecord = {
      changedBySubject: `subscription-webhook:${input.provider}`,
      currentRevisionNumber: this.record!.currentRevisionNumber + 1,
      effectiveAt: input.occurredAt,
      limits: input.limits,
      plan: input.plan,
      provider: input.provider,
      providerCustomerId: input.providerCustomerId,
      providerSubscriptionId: input.providerSubscriptionId,
      status: input.status,
      updatedAt: input.receivedAt,
      workspaceId: input.workspaceId,
    };
    this.record = record;
    this.revisions.push({
      changedBySubject: record.changedBySubject,
      effectiveAt: record.effectiveAt,
      limits: record.limits,
      plan: record.plan,
      provider: input.provider,
      providerCustomerId: input.providerCustomerId,
      providerEventId: input.eventId,
      providerSubscriptionId: input.providerSubscriptionId,
      revisionNumber: record.currentRevisionNumber,
      source: "provider_webhook",
      status: record.status,
      workspaceId: record.workspaceId,
    });
    return { outcome: "applied" as const, record };
  }
  async findByWorkspace() { return this.record; }
  async findRevisions() { return structuredClone(this.revisions); }
  async getUsage() { return { ...this.usage }; }
  async save(record: SubscriptionRecord) {
    if (this.record) return;
    this.record = structuredClone(record);
    this.revisions.push({
      changedBySubject: record.changedBySubject,
      effectiveAt: record.effectiveAt,
      limits: record.limits,
      plan: record.plan,
      revisionNumber: 1,
      source: "free_default",
      status: record.status,
      workspaceId: record.workspaceId,
    });
  }
}
