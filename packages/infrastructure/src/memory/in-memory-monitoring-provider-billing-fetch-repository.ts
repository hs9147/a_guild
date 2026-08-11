import type {
  MonitoringProviderBillingFetchConfigurationResponse,
  MonitoringProviderBillingFetchRunResponse,
} from "@artist-guild/contracts";
import {
  DomainConflictError,
  type ClaimMonitoringProviderBillingFetchRunInput,
  type ClaimMonitoringProviderBillingFetchRunResult,
  type CompleteMonitoringProviderBillingFetchRunInput,
  type FailMonitoringProviderBillingFetchRunInput,
  type MonitoringProviderBillingFetchConfigurationCursor,
  type MonitoringProviderBillingFetchRepository,
} from "@artist-guild/domain";

export class InMemoryMonitoringProviderBillingFetchRepository
  implements MonitoringProviderBillingFetchRepository
{
  private readonly configurations = new Map<
    string,
    MonitoringProviderBillingFetchConfigurationResponse
  >();
  private readonly runs = new Map<
    string,
    MonitoringProviderBillingFetchRunResponse
  >();

  async createConfiguration(
    record: MonitoringProviderBillingFetchConfigurationResponse,
  ): Promise<void> {
    if (
      this.configurations.has(record.id) ||
      [...this.configurations.values()].some(
        (candidate) =>
          candidate.workspaceId === record.workspaceId &&
          candidate.provider === record.provider,
      )
    ) {
      throw new DomainConflictError(
        "같은 작업공간과 공급자의 청구 fetch 설정이 이미 있습니다.",
      );
    }
    this.configurations.set(record.id, structuredClone(record));
  }

  async updateConfiguration(
    record: MonitoringProviderBillingFetchConfigurationResponse,
  ): Promise<void> {
    const existing = this.configurations.get(record.id);
    if (!existing || existing.workspaceId !== record.workspaceId) {
      throw new Error("청구 fetch 설정을 갱신할 수 없습니다.");
    }
    if (
      existing.provider !== record.provider ||
      existing.createdAt !== record.createdAt ||
      existing.createdBySubject !== record.createdBySubject
    ) {
      throw new Error("청구 fetch 설정 식별 정보는 변경할 수 없습니다.");
    }
    this.configurations.set(record.id, structuredClone(record));
  }

  async findConfigurationById(
    workspaceId: string,
    configurationId: string,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse | null> {
    const record = this.configurations.get(configurationId);
    return record?.workspaceId === workspaceId
      ? structuredClone(record)
      : null;
  }

  async findAllConfigurations(
    workspaceId: string,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse[]> {
    return [...this.configurations.values()]
      .filter((record) => record.workspaceId === workspaceId)
      .sort(
        (left, right) =>
          left.provider.localeCompare(right.provider) ||
          left.id.localeCompare(right.id),
      )
      .map((record) => structuredClone(record));
  }

  async findEnabledConfigurations(
    limit: number,
    after?: MonitoringProviderBillingFetchConfigurationCursor,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse[]> {
    const records = [...this.configurations.values()]
      .filter((record) => record.enabled)
      .sort(
        (left, right) =>
          left.workspaceId.localeCompare(right.workspaceId) ||
          left.id.localeCompare(right.id),
      );
    const startIndex = after
      ? records.findIndex(
          (record) => compareConfigurationToCursor(record, after) > 0,
        )
      : 0;
    const rotated =
      after && records.length > 0
        ? startIndex < 0
          ? records
          : [...records.slice(startIndex), ...records.slice(0, startIndex)]
        : records;
    return rotated
      .slice(0, limit)
      .map((record) => structuredClone(record));
  }

  async claimRun(
    input: ClaimMonitoringProviderBillingFetchRunInput,
  ): Promise<ClaimMonitoringProviderBillingFetchRunResult> {
    const configuration = this.configurations.get(input.configuration.id);
    if (!configuration || !configuration.enabled) {
      return {
        acquired: false,
        reason: "configuration_disabled",
      };
    }
    if (!sameConfiguration(configuration, input.configuration)) {
      return {
        acquired: false,
        reason: "configuration_changed",
      };
    }
    const key = runKey(input);
    const existing = this.runs.get(key);
    if (existing) {
      if (existing.status === "succeeded") {
        return {
          acquired: false,
          reason: "already_finished",
          run: structuredClone(existing),
        };
      }
      if (
        existing.status === "running" &&
        existing.updatedAt > input.reclaimBefore
      ) {
        return {
          acquired: false,
          reason: "in_progress",
          run: structuredClone(existing),
        };
      }
      if (
        existing.status === "failed" &&
        existing.updatedAt > input.retryBefore
      ) {
        return {
          acquired: false,
          reason: "retry_delayed",
          run: structuredClone(existing),
        };
      }
      const reclaimed: MonitoringProviderBillingFetchRunResponse = {
        ...existing,
        attemptCount: existing.attemptCount + 1,
        startedAt: input.startedAt,
        status: "running",
        updatedAt: input.startedAt,
      };
      delete reclaimed.billingImportId;
      delete reclaimed.errorCode;
      delete reclaimed.finishedAt;
      this.runs.set(key, reclaimed);
      return { acquired: true, run: structuredClone(reclaimed) };
    }
    const run: MonitoringProviderBillingFetchRunResponse = {
      attemptCount: 1,
      configurationId: input.configuration.id,
      id: input.id,
      periodEndedAt: input.periodEndedAt,
      periodStartedAt: input.periodStartedAt,
      provider: input.configuration.provider,
      startedAt: input.startedAt,
      status: "running",
      updatedAt: input.startedAt,
      workspaceId: input.configuration.workspaceId,
    };
    this.runs.set(key, run);
    return { acquired: true, run: structuredClone(run) };
  }

  async completeRun(
    input: CompleteMonitoringProviderBillingFetchRunInput,
  ): Promise<MonitoringProviderBillingFetchRunResponse> {
    const entry = this.findRunEntry(input.workspaceId, input.runId);
    if (
      !entry ||
      entry[1].status !== "running" ||
      entry[1].attemptCount !== input.attemptCount
    ) {
      throw new Error("running 청구 fetch 실행을 완료할 수 없습니다.");
    }
    const completed: MonitoringProviderBillingFetchRunResponse = {
      ...entry[1],
      billingImportId: input.billingImportId,
      finishedAt: input.finishedAt,
      status: "succeeded",
      updatedAt: input.finishedAt,
    };
    delete completed.errorCode;
    this.runs.set(entry[0], completed);
    return structuredClone(completed);
  }

  async failRun(
    input: FailMonitoringProviderBillingFetchRunInput,
  ): Promise<MonitoringProviderBillingFetchRunResponse> {
    const entry = this.findRunEntry(input.workspaceId, input.runId);
    if (
      !entry ||
      entry[1].status !== "running" ||
      entry[1].attemptCount !== input.attemptCount
    ) {
      throw new Error("running 청구 fetch 실행을 실패 처리할 수 없습니다.");
    }
    const failed: MonitoringProviderBillingFetchRunResponse = {
      ...entry[1],
      errorCode: input.errorCode,
      finishedAt: input.failedAt,
      lastFailedAt: input.failedAt,
      lastFailureCode: input.errorCode,
      status: "failed",
      updatedAt: input.failedAt,
    };
    this.runs.set(entry[0], failed);
    return structuredClone(failed);
  }

  async findRuns(
    workspaceId: string,
    limit: number,
    configurationId?: string,
  ): Promise<MonitoringProviderBillingFetchRunResponse[]> {
    return [...this.runs.values()]
      .filter(
        (run) =>
          run.workspaceId === workspaceId &&
          (!configurationId || run.configurationId === configurationId),
      )
      .sort(
        (left, right) =>
          right.startedAt.localeCompare(left.startedAt) ||
          right.id.localeCompare(left.id),
      )
      .slice(0, limit)
      .map((run) => structuredClone(run));
  }

  private findRunEntry(
    workspaceId: string,
    runId: string,
  ): [string, MonitoringProviderBillingFetchRunResponse] | undefined {
    return [...this.runs.entries()].find(
      ([, run]) => run.workspaceId === workspaceId && run.id === runId,
    );
  }
}

function compareConfigurationToCursor(
  record: MonitoringProviderBillingFetchConfigurationResponse,
  cursor: MonitoringProviderBillingFetchConfigurationCursor,
): number {
  return (
    record.workspaceId.localeCompare(cursor.workspaceId) ||
    record.id.localeCompare(cursor.configurationId)
  );
}

function runKey(input: ClaimMonitoringProviderBillingFetchRunInput): string {
  return [
    input.configuration.workspaceId,
    input.configuration.id,
    input.periodStartedAt,
    input.periodEndedAt,
  ].join("\u0000");
}

function sameConfiguration(
  current: MonitoringProviderBillingFetchConfigurationResponse,
  candidate: MonitoringProviderBillingFetchConfigurationResponse,
): boolean {
  return (
    current.id === candidate.id &&
    current.workspaceId === candidate.workspaceId &&
    current.provider === candidate.provider &&
    current.endpointUrl === candidate.endpointUrl &&
    current.authSecretReference === candidate.authSecretReference &&
    current.intervalMs === candidate.intervalMs &&
    current.lookbackMs === candidate.lookbackMs &&
    current.enabled === candidate.enabled &&
    current.createdBySubject === candidate.createdBySubject &&
    current.updatedBySubject === candidate.updatedBySubject &&
    current.createdAt === candidate.createdAt &&
    current.updatedAt === candidate.updatedAt
  );
}
