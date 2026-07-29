import type { MonitoringAllowlistEntryResponse } from "@artist-guild/contracts";

export interface SaveMonitoringAllowlistEntryResult {
  created: boolean;
  entry: MonitoringAllowlistEntryResponse;
}

export interface MonitoringAllowlistRepository {
  delete(workspaceId: string, entryId: string): Promise<boolean>;
  findAll(
    workspaceId: string,
    workId?: string,
  ): Promise<MonitoringAllowlistEntryResponse[]>;
  findById(
    workspaceId: string,
    entryId: string,
  ): Promise<MonitoringAllowlistEntryResponse | null>;
  save(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<SaveMonitoringAllowlistEntryResult>;
  update(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<MonitoringAllowlistEntryResponse | null>;
}
