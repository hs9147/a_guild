import type { OutboxEvent } from "../events/outbox-event.js";

export interface WorkspaceDataExportItem {
  data: Record<string, unknown>;
  section: string;
}

export interface WorkspaceDataExportRecord {
  contentSha256: string;
  createdAt: string;
  id: string;
  recordCount: number;
  requestedBySubjectHash: string;
  sectionCounts: Record<string, number>;
  workspaceId: string;
}

export interface WorkspaceDataExportRepository {
  listItems(workspaceId: string, limit: number): Promise<WorkspaceDataExportItem[]>;
  saveExport(record: WorkspaceDataExportRecord, event: OutboxEvent): Promise<void>;
}
