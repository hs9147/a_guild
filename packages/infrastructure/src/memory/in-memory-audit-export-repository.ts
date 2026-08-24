import type {
  AuditExportEvent,
  AuditExportRecord,
  AuditExportRepository,
  OutboxEvent,
} from "@artist-guild/domain";

export class InMemoryAuditExportRepository implements AuditExportRepository {
  readonly exports: AuditExportRecord[] = [];

  constructor(private readonly events: AuditExportEvent[] = []) {}

  async listEvents(input: {
    from: string;
    limit: number;
    to: string;
    workspaceId: string;
  }): Promise<AuditExportEvent[]> {
    return this.events
      .filter((event) =>
        event.workspaceId === input.workspaceId &&
        event.occurredAt >= input.from && event.occurredAt <= input.to,
      )
      .sort((left, right) =>
        left.occurredAt.localeCompare(right.occurredAt) ||
        left.id.localeCompare(right.id),
      )
      .slice(0, input.limit)
      .map((event) => structuredClone(event));
  }

  async saveExport(record: AuditExportRecord, event: OutboxEvent): Promise<void> {
    this.exports.push(structuredClone(record));
    this.events.push(structuredClone(event));
  }
}
