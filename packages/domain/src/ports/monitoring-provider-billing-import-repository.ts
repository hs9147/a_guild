import type {
  MonitoringProviderBillingImportResponse,
  MonitoringProviderBillingImportRowResponse,
} from "@artist-guild/contracts";

export interface MonitoringProviderBillingImportSnapshot {
  record: MonitoringProviderBillingImportResponse;
  rows: MonitoringProviderBillingImportRowResponse[];
}

export interface SaveMonitoringProviderBillingImportResult
  extends MonitoringProviderBillingImportSnapshot {
  created: boolean;
}

export interface ListMonitoringProviderBillingImportsInput {
  limit: number;
  provider?: string;
  workspaceId: string;
}

export interface MonitoringProviderBillingImportRepository {
  findAll(
    input: ListMonitoringProviderBillingImportsInput,
  ): Promise<MonitoringProviderBillingImportResponse[]>;
  findById(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportResponse | null>;
  findRows(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportRowResponse[]>;
  save(
    snapshot: MonitoringProviderBillingImportSnapshot,
  ): Promise<SaveMonitoringProviderBillingImportResult>;
}
