import type {
  FindMonitoringProviderCallsInput,
  FinishMonitoringProviderCallInput,
  MonitoringProviderCallRecord,
  MonitoringProviderCallRepository,
} from "@artist-guild/domain";

export class InMemoryMonitoringProviderCallRepository
  implements MonitoringProviderCallRepository
{
  private readonly calls = new Map<
    string,
    MonitoringProviderCallRecord
  >();

  async findAll(
    input: FindMonitoringProviderCallsInput,
  ): Promise<MonitoringProviderCallRecord[]> {
    return [...this.calls.values()]
      .filter(
        (call) =>
          call.workspaceId === input.workspaceId &&
          call.startedAt >= input.from &&
          call.startedAt <= input.to &&
          (!input.workId || call.workId === input.workId) &&
          (!input.provider || call.provider === input.provider) &&
          (!input.providerRequestId ||
            call.providerRequestId === input.providerRequestId) &&
          (!input.status || call.status === input.status) &&
          (!input.monitoringRunId ||
            call.monitoringRunId === input.monitoringRunId),
      )
      .sort(
        (left, right) =>
          right.startedAt.localeCompare(left.startedAt) ||
          right.id.localeCompare(left.id),
      )
      .slice(0, input.limit)
      .map((call) => structuredClone(call));
  }

  async findById(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderCallRecord | null> {
    const call = this.calls.get(callId);

    return call?.workspaceId === workspaceId
      ? structuredClone(call)
      : null;
  }

  async findByProviderRequestIds(
    workspaceId: string,
    provider: string,
    providerRequestIds: readonly string[],
  ): Promise<MonitoringProviderCallRecord[]> {
    const ids = new Set(providerRequestIds);
    return [...this.calls.values()]
      .filter(
        (call) =>
          call.workspaceId === workspaceId &&
          call.provider === provider &&
          Boolean(call.providerRequestId && ids.has(call.providerRequestId)),
      )
      .sort(
        (left, right) =>
          left.startedAt.localeCompare(right.startedAt) ||
          left.id.localeCompare(right.id),
      )
      .map((call) => structuredClone(call));
  }

  async finish(
    workspaceId: string,
    callId: string,
    input: FinishMonitoringProviderCallInput,
  ): Promise<MonitoringProviderCallRecord> {
    const call = this.calls.get(callId);

    if (
      !call ||
      call.workspaceId !== workspaceId ||
      call.status !== "started"
    ) {
      throw new Error(
        "started 상태의 공급자 호출을 완료할 수 없습니다.",
      );
    }

    const finished: MonitoringProviderCallRecord = {
      ...call,
      ...structuredClone(input),
    };
    this.calls.set(callId, finished);
    return structuredClone(finished);
  }

  async start(call: MonitoringProviderCallRecord): Promise<void> {
    if (this.calls.has(call.id)) {
      throw new Error("공급자 호출 식별자가 이미 존재합니다.");
    }

    this.calls.set(call.id, structuredClone(call));
  }
}
