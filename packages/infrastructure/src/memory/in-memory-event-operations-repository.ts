import type { EventOperationsMetrics, EventOperationsRepository } from "@artist-guild/domain";

export class InMemoryEventOperationsRepository implements EventOperationsRepository {
  readonly retentionRuns: Awaited<ReturnType<EventOperationsRepository["prune"]>>[] = [];
  constructor(public snapshot: EventOperationsMetrics = { inbox: { completed: 0, failed: 0, maximumAttempts: 0, processing: 0 }, outbox: { failed: 0, maximumAttempts: 0, pending: 0, publishedRetained: 0 } }) {}
  async metrics() { return structuredClone(this.snapshot); }
  async prune(input: Parameters<EventOperationsRepository["prune"]>[0]) {
    const result = { completedAt: input.completedAt, inboxBefore: input.inboxBefore, inboxDeleted: 0, outboxBefore: input.outboxBefore, outboxDeleted: 0, runId: input.runId };
    this.retentionRuns.push(result); return result;
  }
}
