import type { OutboxEvent, WorkspaceDataExportItem, WorkspaceDataExportRecord, WorkspaceDataExportRepository } from "@artist-guild/domain";

export class InMemoryWorkspaceDataExportRepository implements WorkspaceDataExportRepository {
  readonly exports: WorkspaceDataExportRecord[] = [];
  readonly events: OutboxEvent[] = [];
  constructor(private readonly items: WorkspaceDataExportItem[] = []) {}
  async listItems(_workspaceId: string, limit: number) { return this.items.slice(0, limit).map((item) => structuredClone(item)); }
  async saveExport(record: WorkspaceDataExportRecord, event: OutboxEvent) { this.exports.push(structuredClone(record)); this.events.push(structuredClone(event)); }
}
