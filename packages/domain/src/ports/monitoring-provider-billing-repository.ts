import type { MonitoringProviderBillingRecordResponse } from "@artist-guild/contracts";

export interface SaveMonitoringProviderBillingRecordResult {
  created: boolean;
  record: MonitoringProviderBillingRecordResponse;
}

export interface MonitoringProviderBillingRepository {
  findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]>;
  save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult>;
}
