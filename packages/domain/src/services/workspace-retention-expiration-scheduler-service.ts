import type { WorkDependencies } from "../model/work.js";
import type {
  WorkspaceRetentionExpirationRepository,
  WorkspaceRetentionPolicy,
} from "../ports/workspace-retention-expiration-repository.js";
import type { WorkspaceRetentionExpirationService } from "./workspace-retention-expiration-service.js";

export interface WorkspaceRetentionExpirationSchedulerOptions {
  batchSize?: number;
  failureRetryDelayMs?: number;
  leaseMs?: number;
  workerId?: string;
}

export class WorkspaceRetentionExpirationSchedulerService {
  private readonly batchSize: number;
  private readonly failureRetryDelayMs: number;
  private readonly leaseMs: number;
  private readonly workerId: string;

  constructor(
    private readonly repository: Pick<
      WorkspaceRetentionExpirationRepository,
      "claimDueRetentionExpirations"
    >,
    private readonly executor: Pick<WorkspaceRetentionExpirationService, "executeSystem">,
    private readonly policy: WorkspaceRetentionPolicy,
    private readonly dependencies: WorkDependencies,
    options: WorkspaceRetentionExpirationSchedulerOptions = {},
  ) {
    validatePolicy(policy);
    this.batchSize = positiveInteger(options.batchSize, 20, "보존 만료 batch 크기");
    this.failureRetryDelayMs = positiveInteger(
      options.failureRetryDelayMs,
      60 * 60_000,
      "보존 만료 실패 재시도 지연",
    );
    this.leaseMs = positiveInteger(options.leaseMs, 60 * 60_000, "보존 만료 claim lease");
    this.workerId = options.workerId?.trim() ||
      `workspace-retention-expiration-${dependencies.ids.next()}`;
  }

  async tick(): Promise<{ claimed: number; completed: number; failed: number }> {
    const now = this.dependencies.clock.now();
    const claimOwner = `${this.workerId}:${this.dependencies.ids.next()}`.slice(0, 200);
    const claimed = await this.repository.claimDueRetentionExpirations({
      claimedUntil: new Date(now.getTime() + this.leaseMs).toISOString(),
      failedBefore: new Date(now.getTime() - this.failureRetryDelayMs).toISOString(),
      limit: this.batchSize,
      now: now.toISOString(),
      policy: this.policy,
      workerId: claimOwner,
    });
    let completed = 0;
    let failed = 0;
    for (const claim of claimed) {
      try {
        await this.executor.executeSystem(claim);
        completed += 1;
      } catch {
        failed += 1;
      }
    }
    return { claimed: claimed.length, completed, failed };
  }
}

function validatePolicy(policy: WorkspaceRetentionPolicy): void {
  if (!policy.version.trim() || policy.version.trim().length > 100) {
    throw new Error("보존 만료 정책 버전이 올바르지 않습니다.");
  }
  for (const days of [
    policy.activeLicenseRetentionDays,
    policy.evidencePackageRetentionDays,
    policy.licenseDocumentRetentionDays,
  ]) {
    if (!Number.isSafeInteger(days) || days < 1 || days > 36_500) {
      throw new Error("보존 만료 기간은 1~36500일이어야 합니다.");
    }
  }
}

function positiveInteger(value: number | undefined, fallback: number, label: string): number {
  const normalized = value ?? fallback;
  if (!Number.isSafeInteger(normalized) || normalized < 1) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}
