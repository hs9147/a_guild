export interface MonitoringProviderBillingSourceRecord {
  archivedAt: string;
  contentType: string;
  importId: string;
  objectKey: string;
  sha256: string;
  sizeBytes: number;
  workspaceId: string;
}

export interface SaveMonitoringProviderBillingSourceResult {
  created: boolean;
  record: MonitoringProviderBillingSourceRecord;
}

export interface MonitoringProviderBillingSourceRepository {
  save(
    record: MonitoringProviderBillingSourceRecord,
  ): Promise<SaveMonitoringProviderBillingSourceResult>;
}
