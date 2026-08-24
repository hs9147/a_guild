import type { WorkDependencies } from "../model/work.js";
import type { WorkspaceDeletionBackupProofRepository } from "../ports/workspace-deletion-backup-proof.js";
import type { WorkspaceDeletionBackupProofService } from "./workspace-deletion-backup-proof-service.js";

export interface WorkspaceDeletionBackupProofSchedulerOptions {
  batchSize?: number;
  leaseMs?: number;
  retryDelayMs?: number;
  workerId?: string;
}

export class WorkspaceDeletionBackupProofSchedulerService {
  private readonly batchSize: number;
  private readonly leaseMs: number;
  private readonly retryDelayMs: number;
  private readonly workerId: string;

  constructor(
    private readonly repository: Pick<
      WorkspaceDeletionBackupProofRepository,
      "claimDueBackupProofs"
    >,
    private readonly verifier: Pick<
      WorkspaceDeletionBackupProofService,
      "verifySystem"
    >,
    private readonly dependencies: WorkDependencies,
    options: WorkspaceDeletionBackupProofSchedulerOptions = {},
  ) {
    this.batchSize = positiveInteger(options.batchSize, 20, "백업 증명 batch 크기");
    this.leaseMs = positiveInteger(options.leaseMs, 15 * 60_000, "백업 증명 claim lease");
    this.retryDelayMs = positiveInteger(
      options.retryDelayMs,
      60 * 60_000,
      "백업 증명 재확인 지연",
    );
    this.workerId = options.workerId?.trim() ||
      `workspace-deletion-backup-proof-${dependencies.ids.next()}`;
  }

  async tick(): Promise<{
    claimed: number;
    failed: number;
    pending: number;
    verified: number;
  }> {
    const now = this.dependencies.clock.now();
    const claimOwner = `${this.workerId}:${this.dependencies.ids.next()}`.slice(0, 200);
    const claimed = await this.repository.claimDueBackupProofs({
      claimedUntil: new Date(now.getTime() + this.leaseMs).toISOString(),
      limit: this.batchSize,
      now: now.toISOString(),
      retryBefore: new Date(now.getTime() - this.retryDelayMs).toISOString(),
      workerId: claimOwner,
    });
    let failed = 0;
    let pending = 0;
    let verified = 0;
    for (const proof of claimed) {
      try {
        const result = await this.verifier.verifySystem(
          proof.workspaceId,
          proof.requestId,
          proof.boundaryAt,
          proof.claimOwner,
        );
        if (result === "verified") verified += 1;
        else pending += 1;
      } catch {
        failed += 1;
      }
    }
    return { claimed: claimed.length, failed, pending, verified };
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
