import type { WorkDependencies } from "../model/work.js";
import type { WorkspaceDeletionRepository } from "../ports/workspace-deletion-repository.js";
import type { WorkspaceDeletionService } from "./workspace-deletion-service.js";

export interface WorkspaceDeletionSchedulerOptions {
  batchSize?: number;
  failureRetryDelayMs?: number;
  leaseMs?: number;
  workerId?: string;
}

export class WorkspaceDeletionSchedulerService {
  private readonly batchSize: number;
  private readonly failureRetryDelayMs: number;
  private readonly leaseMs: number;
  private readonly workerId: string;

  constructor(
    private readonly requests: Pick<WorkspaceDeletionRepository, "claimDue">,
    private readonly executor: Pick<WorkspaceDeletionService, "executeSystem">,
    private readonly dependencies: WorkDependencies,
    options: WorkspaceDeletionSchedulerOptions = {},
  ) {
    this.batchSize = positiveInteger(options.batchSize, 20, "삭제 batch 크기");
    this.failureRetryDelayMs = positiveInteger(
      options.failureRetryDelayMs,
      15 * 60_000,
      "삭제 실패 재시도 지연",
    );
    this.leaseMs = positiveInteger(
      options.leaseMs,
      60 * 60_000,
      "삭제 claim lease",
    );
    this.workerId =
      options.workerId?.trim() ||
      `workspace-deletion-scheduler-${dependencies.ids.next()}`;
  }

  async tick(): Promise<{ claimed: number; completed: number; failed: number }> {
    const now = this.dependencies.clock.now();
    const claimed = await this.requests.claimDue({
      claimedUntil: new Date(now.getTime() + this.leaseMs).toISOString(),
      failedBefore: new Date(
        now.getTime() - this.failureRetryDelayMs,
      ).toISOString(),
      limit: this.batchSize,
      now: now.toISOString(),
      workerId: this.workerId,
    });
    let completed = 0;
    let failed = 0;
    for (const request of claimed) {
      try {
        await this.executor.executeSystem(
          request.workspaceId,
          request.requestId,
        );
        completed += 1;
      } catch {
        failed += 1;
      }
    }
    return { claimed: claimed.length, completed, failed };
  }
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  label: string,
): number {
  const normalized = value ?? fallback;
  if (!Number.isSafeInteger(normalized) || normalized < 1) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}
