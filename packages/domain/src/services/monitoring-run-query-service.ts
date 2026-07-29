import type {
  MonitoringRunResponse,
  MonitoringRunStatus,
  MonitoringRunSummaryResponse,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { Clock } from "../model/work.js";
import type {
  MonitoringRunQueryRepository,
  SummarizeMonitoringRunsInput,
} from "../ports/monitoring-run-repository.js";

const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1_000;
const DEFAULT_LIMIT = 50;
const MAXIMUM_LIMIT = 200;

export interface MonitoringRunQuery {
  from?: string;
  provider?: string;
  to?: string;
  workId?: string;
  workspaceId: string;
}

export interface ListMonitoringRunsQuery extends MonitoringRunQuery {
  limit?: number;
  status?: MonitoringRunStatus;
}

export class MonitoringRunQueryService {
  constructor(
    private readonly runs: MonitoringRunQueryRepository,
    private readonly clock: Clock,
  ) {}

  async list(
    query: ListMonitoringRunsQuery,
  ): Promise<MonitoringRunResponse[]> {
    const normalized = this.normalize(query);
    const limit = query.limit ?? DEFAULT_LIMIT;

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > MAXIMUM_LIMIT
    ) {
      throw new DomainValidationError(
        `조회 개수는 1 이상 ${MAXIMUM_LIMIT} 이하의 정수여야 합니다.`,
      );
    }

    return this.runs.findAll({
      ...normalized,
      limit,
      ...(query.status ? { status: query.status } : {}),
    });
  }

  async summarize(
    query: MonitoringRunQuery,
  ): Promise<MonitoringRunSummaryResponse> {
    const normalized = this.normalize(query);
    const input: SummarizeMonitoringRunsInput = normalized;
    const metrics = await this.runs.summarize(input);

    return {
      ...metrics,
      period: {
        from: normalized.from,
        to: normalized.to,
      },
    };
  }

  private normalize(query: MonitoringRunQuery): {
    from: string;
    provider?: string;
    to: string;
    workId?: string;
    workspaceId: string;
  } {
    const workspaceId = requiredText(
      query.workspaceId,
      "작업공간 식별자",
      200,
    );
    const provider = optionalText(
      query.provider,
      "모니터링 제공자",
      100,
    );
    const workId = optionalText(
      query.workId,
      "작품 식별자",
      200,
    );
    const now = this.clock.now();
    const to = timestamp(query.to, "조회 종료 시각", now);
    const from = timestamp(
      query.from,
      "조회 시작 시각",
      new Date(to.getTime() - DEFAULT_WINDOW_MS),
    );

    if (from.getTime() > to.getTime()) {
      throw new DomainValidationError(
        "조회 시작 시각은 종료 시각보다 늦을 수 없습니다.",
      );
    }

    return {
      from: from.toISOString(),
      ...(provider ? { provider } : {}),
      to: to.toISOString(),
      ...(workId ? { workId } : {}),
      workspaceId,
    };
  }
}

function timestamp(
  value: string | undefined,
  label: string,
  fallback: Date,
): Date {
  const parsed = value ? new Date(value) : fallback;

  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }

  return parsed;
}

function requiredText(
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

function optionalText(
  value: string | undefined,
  label: string,
  maximumLength: number,
): string | undefined {
  const normalized = value?.trim();

  if (!normalized) {
    return undefined;
  }

  if (normalized.length > maximumLength) {
    throw new DomainValidationError(
      `${label}는 ${maximumLength}자 이하여야 합니다.`,
    );
  }

  return normalized;
}
