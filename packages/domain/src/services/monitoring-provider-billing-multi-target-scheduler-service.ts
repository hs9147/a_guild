import type { WorkDependencies } from "../model/work.js";
import type {
  MonitoringProviderBillingFetchConfigurationCursor,
  MonitoringProviderBillingFetchRepository,
  MonitoringProviderBillingFetchTargetExecutor,
} from "../ports/monitoring-provider-billing-fetch-repository.js";
import type { MonitoringProviderBillingFetchError } from "../ports/monitoring-provider-billing-export-provider.js";
import { DomainValidationError } from "../errors.js";

export interface MonitoringProviderBillingMultiTargetSchedulerOptions {
  batchSize?: number;
  failureRetryDelayMs?: number;
  runningLeaseMs?: number;
}

export interface MonitoringProviderBillingMultiTargetSchedulerTickResult {
  candidates: number;
  claimed: number;
  failed: number;
  skipped: number;
  succeeded: number;
  timestamp: string;
}

export class MonitoringProviderBillingMultiTargetSchedulerService {
  private readonly batchSize: number;
  private readonly failureRetryDelayMs: number;
  private readonly runningLeaseMs: number;
  private cursor: MonitoringProviderBillingFetchConfigurationCursor | undefined;

  constructor(
    private readonly repository: Pick<
      MonitoringProviderBillingFetchRepository,
      | "claimRun"
      | "completeRun"
      | "failRun"
      | "findEnabledConfigurations"
    >,
    private readonly executor: MonitoringProviderBillingFetchTargetExecutor,
    private readonly dependencies: WorkDependencies,
    options: MonitoringProviderBillingMultiTargetSchedulerOptions = {},
  ) {
    this.batchSize = boundedInteger(
      options.batchSize ?? 100,
      1,
      1_000,
      "청구 fetch scheduler 배치 크기",
    );
    this.failureRetryDelayMs = boundedInteger(
      options.failureRetryDelayMs ?? 15 * 60_000,
      1,
      Number.MAX_SAFE_INTEGER,
      "청구 fetch 실패 재시도 지연",
    );
    this.runningLeaseMs = boundedInteger(
      options.runningLeaseMs ?? 5 * 60_000,
      1,
      Number.MAX_SAFE_INTEGER,
      "청구 fetch 실행 lease",
    );
  }

  async tick(): Promise<MonitoringProviderBillingMultiTargetSchedulerTickResult> {
    const now = this.dependencies.clock.now();
    const nowMs = now.getTime();
    const timestamp = now.toISOString();
    const configurations =
      await this.repository.findEnabledConfigurations(
        this.batchSize,
        this.cursor,
      );
    const lastConfiguration = configurations.at(-1);
    if (lastConfiguration) {
      this.cursor = {
        configurationId: lastConfiguration.id,
        workspaceId: lastConfiguration.workspaceId,
      };
    }
    let claimed = 0;
    let failed = 0;
    let skipped = 0;
    let succeeded = 0;

    for (const configuration of configurations) {
      const boundaryMs =
        Math.floor(nowMs / configuration.intervalMs) *
        configuration.intervalMs;
      const periodEndedAt = new Date(boundaryMs - 1).toISOString();
      const periodStartedAt = new Date(
        boundaryMs - configuration.lookbackMs,
      ).toISOString();
      let claim;
      try {
        claim = await this.repository.claimRun({
          configuration,
          id: this.dependencies.ids.next(),
          periodEndedAt,
          periodStartedAt,
          reclaimBefore: new Date(
            nowMs - this.runningLeaseMs,
          ).toISOString(),
          retryBefore: new Date(
            nowMs - this.failureRetryDelayMs,
          ).toISOString(),
          startedAt: timestamp,
        });
      } catch {
        failed += 1;
        continue;
      }
      if (!claim.acquired) {
        skipped += 1;
        continue;
      }
      claimed += 1;
      try {
        const result = await this.executor.execute({
          configuration,
          periodEndedAt,
          periodStartedAt,
        });
        await this.repository.completeRun({
          attemptCount: claim.run.attemptCount,
          billingImportId: result.billingImportId,
          finishedAt: this.dependencies.clock.now().toISOString(),
          runId: claim.run.id,
          workspaceId: configuration.workspaceId,
        });
        succeeded += 1;
      } catch (error) {
        try {
          await this.repository.failRun({
            attemptCount: claim.run.attemptCount,
            errorCode: fetchFailureCode(error),
            failedAt: this.dependencies.clock.now().toISOString(),
            runId: claim.run.id,
            workspaceId: configuration.workspaceId,
          });
        } catch {
          // The running lease remains reclaimable if failure persistence fails.
        }
        failed += 1;
      }
    }

    return {
      candidates: configurations.length,
      claimed,
      failed,
      skipped,
      succeeded,
      timestamp,
    };
  }
}

function fetchFailureCode(error: unknown): string {
  const candidate = error as Partial<MonitoringProviderBillingFetchError>;
  const code = typeof candidate?.code === "string"
    ? candidate.code.trim()
    : "";
  return /^[a-z0-9_]{1,100}$/u.test(code)
    ? code
    : "billing_fetch_failed";
}

function boundedInteger(
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new DomainValidationError(
      `${label}은 ${minimum}~${maximum} 정수여야 합니다.`,
    );
  }
  return value;
}
