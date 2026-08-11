import type { MonitoringProviderBillingRecordResponse } from "@artist-guild/contracts";

export interface SaveMonitoringProviderBillingRecordResult {
  created: boolean;
  record: MonitoringProviderBillingRecordResponse;
}

export interface MonitoringProviderBillingRepository {
  appendCorrection(
    candidate: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult>;
  findAllByCallId(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderBillingRecordResponse[]>;
  findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]>;
  save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult>;
}
