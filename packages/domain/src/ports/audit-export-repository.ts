import type { OutboxEvent } from "../events/outbox-event.js";

export interface AuditExportEvent {
  aggregateId: string;
  aggregateType: string;
  id: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  type: string;
  version: number;
  workspaceId: string;
}

export interface AuditExportRecord {
  contentSha256: string;
  createdAt: string;
  eventCount: number;
  format: "ndjson";
  from: string;
  id: string;
  requestedBySubjectHash: string;
  to: string;
  workspaceId: string;
}

export interface AuditExportRepository {
  listEvents(input: {
    from: string;
    limit: number;
    to: string;
    workspaceId: string;
  }): Promise<AuditExportEvent[]>;
  saveExport(record: AuditExportRecord, event: OutboxEvent): Promise<void>;
}
