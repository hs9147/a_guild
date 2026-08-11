import type { MonitoringProviderCallRecord } from "../model/monitoring-provider-call.js";

export interface FindMonitoringProviderCallsInput {
  from: string;
  limit: number;
  monitoringRunId?: string;
  provider?: string;
  providerRequestId?: string;
  status?: MonitoringProviderCallRecord["status"];
  to: string;
  workId?: string;
  workspaceId: string;
}

export interface FinishMonitoringProviderCallInput {
  errorCode?: string;
  finishedAt: string;
  providerRequestId?: string;
  status: "failed" | "succeeded";
  updatedAt: string;
}

export interface MonitoringProviderCallRepository {
  findAll(
    input: FindMonitoringProviderCallsInput,
  ): Promise<MonitoringProviderCallRecord[]>;
  findById(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderCallRecord | null>;
  findByProviderRequestIds(
    workspaceId: string,
    provider: string,
    providerRequestIds: readonly string[],
  ): Promise<MonitoringProviderCallRecord[]>;
  finish(
    workspaceId: string,
    callId: string,
    input: FinishMonitoringProviderCallInput,
  ): Promise<MonitoringProviderCallRecord>;
  start(call: MonitoringProviderCallRecord): Promise<void>;
}
