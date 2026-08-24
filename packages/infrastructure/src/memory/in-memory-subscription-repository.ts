import type {
  ApplySubscriptionProviderEventInput,
  ApplySubscriptionProviderEventResult,
  MonitoringRunQueryRepository,
  SubscriptionRecord,
  SubscriptionRepository,
  SubscriptionRevisionRecord,
  VaultFileRepository,
  WorkRepository,
} from "@artist-guild/domain";
import { DomainConflictError } from "@artist-guild/domain";

export class InMemorySubscriptionRepository
  implements SubscriptionRepository
{
  private readonly records = new Map<string, SubscriptionRecord>();
  private readonly revisions = new Map<string, SubscriptionRevisionRecord[]>();
  private readonly providerEvents = new Map<string, string>();

  constructor(
    private readonly works: WorkRepository,
    private readonly vaultFiles: VaultFileRepository,
    private readonly monitoringRuns: MonitoringRunQueryRepository,
  ) {}

  async findByWorkspace(workspaceId: string): Promise<SubscriptionRecord | null> {
    const record = this.records.get(workspaceId);
    return record ? structuredClone(record) : null;
  }

  async findRevisions(
    workspaceId: string,
  ): Promise<SubscriptionRevisionRecord[]> {
    return structuredClone(this.revisions.get(workspaceId) ?? []);
  }

  async applyProviderEvent(
    input: ApplySubscriptionProviderEventInput,
  ): Promise<ApplySubscriptionProviderEventResult> {
    const eventKey = `${input.provider}:${input.eventId}`;
    const knownHash = this.providerEvents.get(eventKey);
    const current = this.records.get(input.workspaceId);
    if (!current) throw new Error("구독 기본 원장을 찾을 수 없습니다.");
    if (knownHash) {
      if (knownHash !== input.payloadSha256) {
        throw new DomainConflictError(
          "같은 구독 공급자 이벤트 ID에 다른 payload가 전달되었습니다.",
        );
      }
      return { outcome: "duplicate", record: structuredClone(current) };
    }

    this.providerEvents.set(eventKey, input.payloadSha256);
    if (
      current.provider &&
      Date.parse(input.occurredAt) <= Date.parse(current.effectiveAt)
    ) {
      return { outcome: "stale", record: structuredClone(current) };
    }

    const next: SubscriptionRecord = {
      changedBySubject: `subscription-webhook:${input.provider}`,
      currentRevisionNumber: current.currentRevisionNumber + 1,
      effectiveAt: input.occurredAt,
      limits: structuredClone(input.limits),
      plan: input.plan,
      provider: input.provider,
      providerCustomerId: input.providerCustomerId,
      providerSubscriptionId: input.providerSubscriptionId,
      status: input.status,
      updatedAt: input.receivedAt,
      workspaceId: input.workspaceId,
    };
    this.records.set(input.workspaceId, structuredClone(next));
    const revisions = this.revisions.get(input.workspaceId) ?? [];
    revisions.push(providerRevision(next, input));
    this.revisions.set(input.workspaceId, revisions);
    return { outcome: "applied", record: structuredClone(next) };
  }

  async getUsage(workspaceId: string, monthStart: string, now: string) {
    const works = await this.works.findAllByWorkspace(workspaceId);
    let storageBytes = 0;
    for (const work of works) {
      const files = await this.vaultFiles.findAllByWork(workspaceId, work.id);
      storageBytes += files.reduce(
        (sum, file) => sum + (file.actualSizeBytes ?? file.expectedSizeBytes),
        0,
      );
    }
    const runs = await this.monitoringRuns.findAll({
      from: monthStart,
      limit: 100_000,
      to: now,
      workspaceId,
    });
    return {
      monitoringRunsThisMonth: runs.length,
      storageBytes,
      workCount: works.length,
    };
  }

  async save(record: SubscriptionRecord): Promise<void> {
    if (!this.records.has(record.workspaceId)) {
      this.records.set(record.workspaceId, structuredClone(record));
      this.revisions.set(record.workspaceId, [
        {
          changedBySubject: record.changedBySubject,
          effectiveAt: record.effectiveAt,
          limits: structuredClone(record.limits),
          plan: record.plan,
          revisionNumber: 1,
          source: "free_default",
          status: record.status,
          workspaceId: record.workspaceId,
        },
      ]);
    }
  }
}

function providerRevision(
  record: SubscriptionRecord,
  input: ApplySubscriptionProviderEventInput,
): SubscriptionRevisionRecord {
  return {
    changedBySubject: record.changedBySubject,
    effectiveAt: record.effectiveAt,
    limits: structuredClone(record.limits),
    plan: record.plan,
    provider: input.provider,
    providerCustomerId: input.providerCustomerId,
    providerEventId: input.eventId,
    providerSubscriptionId: input.providerSubscriptionId,
    revisionNumber: record.currentRevisionNumber,
    source: "provider_webhook",
    status: record.status,
    workspaceId: record.workspaceId,
  };
}
