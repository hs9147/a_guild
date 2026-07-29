import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import type {
  MonitoringRunRecord,
  MonitoringRunTrigger,
} from "../model/monitoring-run.js";
import type { WorkDependencies } from "../model/work.js";
import type { MonitoringRunRepository } from "../ports/monitoring-run-repository.js";
import type {
  WorkMonitoringResult,
  WorkMonitoringService,
} from "./work-monitoring-service.js";

export interface ExecuteMonitoringCommand {
  idempotencyKey: string;
  trigger: MonitoringRunTrigger;
  workId: string;
  workspaceId: string;
}

export type MonitoringExecutionResult =
  | {
      executionStatus: "duplicate";
      run: MonitoringRunRecord;
    }
  | {
      executionStatus: "executed";
      monitoring: WorkMonitoringResult;
      run: MonitoringRunRecord;
    };

export interface MonitoringExecutionServiceOptions {
  leaseDurationMs?: number;
}

export class MonitoringExecutionService {
  private readonly leaseDurationMs: number;

  constructor(
    private readonly target: Pick<
      WorkMonitoringService,
      "monitor" | "providerId"
    >,
    private readonly runs: MonitoringRunRepository,
    private readonly dependencies: WorkDependencies,
    options: MonitoringExecutionServiceOptions = {},
  ) {
    this.leaseDurationMs = positiveInteger(
      options.leaseDurationMs,
      5 * 60_000,
      "모니터링 실행 lease",
    );
  }

  get providerId(): string {
    return this.target.providerId;
  }

  async execute(
    command: ExecuteMonitoringCommand,
  ): Promise<MonitoringExecutionResult> {
    const workspaceId = required(command.workspaceId, "작업공간 식별자");
    const workId = required(command.workId, "작품 식별자");
    const idempotencyKey = required(
      command.idempotencyKey,
      "모니터링 멱등 키",
      200,
    );
    const startedAt = this.dependencies.clock.now();
    const claim = await this.runs.claim({
      id: this.dependencies.ids.next(),
      idempotencyKey,
      provider: this.target.providerId,
      reclaimBefore: new Date(
        startedAt.getTime() - this.leaseDurationMs,
      ).toISOString(),
      startedAt: startedAt.toISOString(),
      trigger: command.trigger,
      workId,
      workspaceId,
    });

    if (!claim.acquired) {
      if (claim.reason === "in_progress") {
        throw new DomainConflictError(
          "동일한 모니터링 실행이 이미 처리 중입니다.",
        );
      }

      return {
        executionStatus: "duplicate",
        run: claim.run,
      };
    }

    let monitoring: WorkMonitoringResult;

    try {
      monitoring = await this.target.monitor(
        workspaceId,
        workId,
        claim.run.id,
      );
    } catch (error) {
      const failedAt = this.dependencies.clock.now().toISOString();

      await this.runs.fail(workspaceId, claim.run.id, {
        errorCode: monitoringErrorCode(error),
        finishedAt: failedAt,
        updatedAt: failedAt,
      });
      throw error;
    }

    const finishedAt = this.dependencies.clock.now().toISOString();
    const run =
      monitoring.status === "completed"
        ? await this.runs.complete(workspaceId, claim.run.id, {
            derivativeFileId: monitoring.derivativeFileId,
            finishedAt,
            matchesReceived: monitoring.matchesReceived,
            recorded: monitoring.recorded,
            status: "completed",
            updatedAt: finishedAt,
          })
        : await this.runs.complete(workspaceId, claim.run.id, {
            finishedAt,
            reason: monitoring.reason,
            status: "skipped",
            updatedAt: finishedAt,
          });

    return {
      executionStatus: "executed",
      monitoring,
      run,
    };
  }
}

function monitoringErrorCode(error: unknown): string {
  if (error instanceof DomainNotFoundError) {
    return "target_not_found";
  }

  if (error instanceof DomainValidationError) {
    return "invalid_target";
  }

  return "provider_execution_failed";
}

function required(
  value: string,
  label: string,
  maximumLength = Number.MAX_SAFE_INTEGER,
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
  const normalized = value ?? fallback;

  if (!Number.isSafeInteger(normalized) || normalized <= 0) {
    throw new DomainValidationError(`${label}는 양의 정수여야 합니다.`);
  }

  return normalized;
}
