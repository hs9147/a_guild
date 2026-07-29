import type { MonitoringProviderBillingRecordResponse } from "@artist-guild/contracts";
import type {
  MonitoringProviderBillingRepository,
  SaveMonitoringProviderBillingRecordResult,
} from "@artist-guild/domain";

export class InMemoryMonitoringProviderBillingRepository
  implements MonitoringProviderBillingRepository
{
  private readonly records = new Map<
    string,
    MonitoringProviderBillingRecordResponse
  >();

  async findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    const ids = new Set(callIds);

    return [...this.records.values()]
      .filter(
        (record) =>
          record.workspaceId === workspaceId &&
          ids.has(record.monitoringProviderCallId),
      )
      .map((record) => structuredClone(record));
  }

  async save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    const existing = [...this.records.values()].find(
      (candidate) =>
        candidate.workspaceId === record.workspaceId &&
        candidate.monitoringProviderCallId ===
          record.monitoringProviderCallId,
    );

    if (existing) {
      return {
        created: false,
        record: structuredClone(existing),
      };
    }

    this.records.set(record.id, structuredClone(record));
    return {
      created: true,
      record: structuredClone(record),
    };
  }
}
