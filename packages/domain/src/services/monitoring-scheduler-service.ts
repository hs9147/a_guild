import type {
  JobEnvelope,
  MonitorWorkPayload,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type { JobQueue } from "../ports/job-queue.js";
import type { MonitoringRunRepository } from "../ports/monitoring-run-repository.js";

export interface MonitoringSchedulerServiceOptions {
  batchSize?: number;
  failureRetryDelayMs?: number;
  intervalMs?: number;
  runningLeaseMs?: number;
}

export interface MonitoringSchedulerTickResult {
  candidates: number;
  failed: number;
  published: number;
  timestamp: string;
}

export class MonitoringSchedulerService {
  private readonly batchSize: number;
  private readonly failureRetryDelayMs: number;
  private readonly intervalMs: number;
  private readonly runningLeaseMs: number;

  constructor(
    private readonly runs: Pick<MonitoringRunRepository, "findDue">,
    private readonly queue: JobQueue,
    private readonly provider: string,
    private readonly dependencies: WorkDependencies,
    options: MonitoringSchedulerServiceOptions = {},
  ) {
    this.provider = required(provider, "모니터링 공급자", 100);
    this.batchSize = boundedInteger(
      options.batchSize,
      100,
      1,
      1_000,
      "모니터링 scheduler 배치 크기",
    );
    this.failureRetryDelayMs = positiveInteger(
      options.failureRetryDelayMs,
      15 * 60_000,
      "모니터링 실패 재시도 지연",
    );
    this.intervalMs = positiveInteger(
      options.intervalMs,
      24 * 60 * 60_000,
      "모니터링 주기",
    );
    this.runningLeaseMs = positiveInteger(
      options.runningLeaseMs,
      5 * 60_000,
      "모니터링 실행 lease",
    );
  }

  get providerId(): string {
    return this.provider;
  }

  async tick(): Promise<MonitoringSchedulerTickResult> {
    const now = this.dependencies.clock.now();
    const timestamp = now.toISOString();
    const candidates = await this.runs.findDue({
      dueBefore: new Date(
        now.getTime() - this.intervalMs,
      ).toISOString(),
      limit: this.batchSize,
      now: timestamp,
      provider: this.provider,
      reclaimBefore: new Date(
        now.getTime() - this.runningLeaseMs,
      ).toISOString(),
      retryBefore: new Date(
        now.getTime() - this.failureRetryDelayMs,
      ).toISOString(),
    });
    let failed = 0;
    let published = 0;

    for (const candidate of candidates) {
      const candidateIntervalMs = candidate.monitoringIntervalMinutes
        ? candidate.monitoringIntervalMinutes * 60_000
        : this.intervalMs;
      const idempotencyKey = `scheduled:${Math.floor(
        now.getTime() / candidateIntervalMs,
      )}`;
      const id = this.dependencies.ids.next();
      const job: JobEnvelope<MonitorWorkPayload> = {
        id,
        occurredAt: timestamp,
        payload: {
          idempotencyKey,
          trigger: "scheduled",
          workId: candidate.workId,
        },
        traceId: id,
        type: "monitor.work.requested",
        version: 1,
        workspaceId: candidate.workspaceId,
      };

      try {
        await this.queue.publish(job);
        published += 1;
      } catch {
        failed += 1;
      }
    }

    return {
      candidates: candidates.length,
      failed,
      published,
      timestamp,
    };
  }
}

function required(
  value: string,
  label: string,
  maximumLength: number,
): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new DomainValidationError(`${label}가 필요합니다.`);
  }

  if (normalized.length > maximumLength) {
    throw new DomainValidationError(
      `${label}는 ${maximumLength}자 이하여야 합니다.`,
    );
  }

  return normalized;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  label: string,
): number {
  return boundedInteger(
    value,
    fallback,
    1,
    Number.MAX_SAFE_INTEGER,
    label,
  );
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  const normalized = value ?? fallback;

  if (
    !Number.isSafeInteger(normalized) ||
    normalized < minimum ||
    normalized > maximum
  ) {
    throw new DomainValidationError(
      `${label}는 ${minimum} 이상 ${maximum} 이하의 정수여야 합니다.`,
    );
  }

  return normalized;
}
