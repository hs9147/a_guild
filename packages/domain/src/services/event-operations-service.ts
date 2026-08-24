import type { WorkDependencies } from "../model/work.js";
import type { EventOperationsRepository } from "../ports/event-operations-repository.js";
import type { WorkspaceService } from "./workspace-service.js";

export interface EventOperationsServiceOptions {
  criticalDelayMs?: number;
  inboxRetentionMs?: number;
  maximumPruneBatch?: number;
  outboxRetentionMs?: number;
  warningDelayMs?: number;
}

export class EventOperationsService {
  private readonly criticalDelayMs: number;
  private readonly inboxRetentionMs: number;
  private readonly maximumPruneBatch: number;
  private readonly outboxRetentionMs: number;
  private readonly warningDelayMs: number;

  constructor(
    private readonly repository: EventOperationsRepository,
    private readonly workspaces: Pick<WorkspaceService, "requirePermission"> | undefined,
    private readonly dependencies: WorkDependencies,
    options: EventOperationsServiceOptions = {},
  ) {
    this.warningDelayMs = options.warningDelayMs ?? 5 * 60_000;
    this.criticalDelayMs = options.criticalDelayMs ?? 30 * 60_000;
    this.outboxRetentionMs = options.outboxRetentionMs ?? 365 * 86_400_000;
    this.inboxRetentionMs = options.inboxRetentionMs ?? 90 * 86_400_000;
    this.maximumPruneBatch = options.maximumPruneBatch ?? 1_000;
    for (const value of [this.warningDelayMs, this.criticalDelayMs, this.outboxRetentionMs, this.inboxRetentionMs, this.maximumPruneBatch]) {
      if (!Number.isSafeInteger(value) || value < 1) throw new Error("이벤트 운영 설정이 올바르지 않습니다.");
    }
    if (this.warningDelayMs >= this.criticalDelayMs) throw new Error("이벤트 지연 임계값 순서가 올바르지 않습니다.");
  }

  async status(input: { subject: string; workspaceId: string }) {
    if (!this.workspaces) throw new Error("작업공간 권한 서비스가 필요합니다.");
    await this.workspaces.requirePermission(input.workspaceId, input.subject, "manage_audit");
    const measuredAt = this.dependencies.clock.now().toISOString();
    const metrics = await this.repository.metrics(input.workspaceId);
    const outboxDelayMs = age(measuredAt, metrics.outbox.oldestPendingAt);
    const inboxDelayMs = age(measuredAt, metrics.inbox.oldestUnfinishedAt);
    const maximumDelayMs = Math.max(outboxDelayMs, inboxDelayMs);
    const status = maximumDelayMs >= this.criticalDelayMs
      ? "critical"
      : maximumDelayMs >= this.warningDelayMs || metrics.outbox.failed > 0 || metrics.inbox.failed > 0
        ? "warning"
        : "ok";
    return { ...metrics, alerts: { criticalDelayMs: this.criticalDelayMs, status, warningDelayMs: this.warningDelayMs }, delays: { inboxOldestMs: inboxDelayMs, outboxOldestMs: outboxDelayMs }, measuredAt };
  }

  async runRetention() {
    const now = this.dependencies.clock.now();
    return this.repository.prune({
      completedAt: now.toISOString(),
      inboxBefore: new Date(now.getTime() - this.inboxRetentionMs).toISOString(),
      limit: this.maximumPruneBatch,
      outboxBefore: new Date(now.getTime() - this.outboxRetentionMs).toISOString(),
      runId: this.dependencies.ids.next(),
    });
  }
}

function age(now: string, then?: string): number { return then ? Math.max(0, new Date(now).getTime() - new Date(then).getTime()) : 0; }
