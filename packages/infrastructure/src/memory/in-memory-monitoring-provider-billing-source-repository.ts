import type {
  MonitoringProviderBillingSourceRecord,
  MonitoringProviderBillingSourceRepository,
  SaveMonitoringProviderBillingSourceResult,
} from "@artist-guild/domain";

export class InMemoryMonitoringProviderBillingSourceRepository
  implements MonitoringProviderBillingSourceRepository
{
  private readonly records = new Map<
    string,
    MonitoringProviderBillingSourceRecord
  >();

  async save(
    record: MonitoringProviderBillingSourceRecord,
  ): Promise<SaveMonitoringProviderBillingSourceResult> {
    const key = `${record.workspaceId}\u0000${record.importId}`;
    const existing = this.records.get(key);
    if (existing) {
      return { created: false, record: structuredClone(existing) };
    }
    this.records.set(key, structuredClone(record));
    return { created: true, record: structuredClone(record) };
  }
}
