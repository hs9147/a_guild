import { DomainValidationError } from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type { MonitoringProviderBillingFetchError } from "../ports/monitoring-provider-billing-export-provider.js";
import type { MonitoringProviderBillingFetchService } from "./monitoring-provider-billing-fetch-service.js";

export interface MonitoringProviderBillingFetchSchedulerOptions {
  failureRetryDelayMs?: number;
  intervalMs?: number;
  lookbackMs?: number;
}

export interface MonitoringProviderBillingFetchSchedulerTickResult {
  created: number;
  failed: number;
  failureCode?: string;
  importId?: string;
  periodEndedAt: string;
  periodStartedAt: string;
  provider: string;
  skipped: number;
  timestamp: string;
  workspaceId: string;
}

export class MonitoringProviderBillingFetchSchedulerService {
  private readonly failureRetryDelayMs: number;
  private readonly intervalMs: number;
  private readonly lookbackMs: number;
  private lastCompletedPeriodEndedAt?: string;
  private lastFailedAtMs: number | undefined;
  private lastFailedPeriodEndedAt: string | undefined;

  constructor(
    private readonly fetcher: Pick<
      MonitoringProviderBillingFetchService,
      "fetch" | "providerId"
    >,
    private readonly workspaceId: string,
    private readonly dependencies: Pick<WorkDependencies, "clock">,
    options: MonitoringProviderBillingFetchSchedulerOptions = {},
  ) {
    this.workspaceId = requiredText(
      workspaceId,
      "청구 fetch 작업공간 식별자",
      200,
    );
    this.intervalMs = positiveInteger(
      options.intervalMs,
      24 * 60 * 60_000,
      "청구 fetch 주기",
    );
    this.lookbackMs = positiveInteger(
      options.lookbackMs,
      this.intervalMs,
      "청구 fetch 조회 기간",
    );
    this.failureRetryDelayMs = positiveInteger(
      options.failureRetryDelayMs,
      15 * 60_000,
      "청구 fetch 실패 재시도 지연",
    );
  }

  get providerId(): string {
    return this.fetcher.providerId;
  }

  get targetWorkspaceId(): string {
    return this.workspaceId;
  }

  async tick(): Promise<MonitoringProviderBillingFetchSchedulerTickResult> {
    const now = this.dependencies.clock.now();
    const nowMs = now.getTime();
    const periodBoundaryMs =
      Math.floor(nowMs / this.intervalMs) * this.intervalMs;
    const periodEndedAt = new Date(periodBoundaryMs - 1).toISOString();
    const periodStartedAt = new Date(
      periodBoundaryMs - this.lookbackMs,
    ).toISOString();
    const base = {
      created: 0,
      failed: 0,
      periodEndedAt,
      periodStartedAt,
      provider: this.fetcher.providerId,
      skipped: 0,
      timestamp: now.toISOString(),
      workspaceId: this.workspaceId,
    };

    if (this.lastCompletedPeriodEndedAt === periodEndedAt) {
      return { ...base, skipped: 1 };
    }
    if (
      this.lastFailedPeriodEndedAt === periodEndedAt &&
      this.lastFailedAtMs !== undefined &&
      nowMs - this.lastFailedAtMs < this.failureRetryDelayMs
    ) {
      return { ...base, skipped: 1 };
    }

    try {
      const result = await this.fetcher.fetch({
        periodEndedAt,
        periodStartedAt,
        workspaceId: this.workspaceId,
      });
      this.lastCompletedPeriodEndedAt = periodEndedAt;
      this.lastFailedAtMs = undefined;
      this.lastFailedPeriodEndedAt = undefined;
      return {
        ...base,
        created: result.created ? 1 : 0,
        importId: result.import.id,
      };
    } catch (error) {
      this.lastFailedAtMs = nowMs;
      this.lastFailedPeriodEndedAt = periodEndedAt;
      return {
        ...base,
        failed: 1,
        failureCode: fetchFailureCode(error),
      };
    }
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

function requiredText(
  value: string,
  label: string,
  maximumLength: number,
): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximumLength ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new DomainValidationError(
      `${label}는 1~${maximumLength}자의 안전한 문자열이어야 합니다.`,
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
  if (!Number.isSafeInteger(normalized) || normalized < 1) {
    throw new DomainValidationError(`${label}은 양의 정수여야 합니다.`);
  }
  return normalized;
}
