import type { MonitoringAllowlistEntryResponse } from "@artist-guild/contracts";
import type {
  MonitoringAllowlistRepository,
  SaveMonitoringAllowlistEntryResult,
} from "@artist-guild/domain";
import { DomainConflictError } from "@artist-guild/domain";

export class InMemoryMonitoringAllowlistRepository
  implements MonitoringAllowlistRepository
{
  private readonly entries = new Map<
    string,
    MonitoringAllowlistEntryResponse
  >();

  async delete(
    workspaceId: string,
    entryId: string,
  ): Promise<boolean> {
    const entry = this.entries.get(entryId);

    if (!entry || entry.workspaceId !== workspaceId) {
      return false;
    }

    return this.entries.delete(entryId);
  }

  async findAll(
    workspaceId: string,
    workId?: string,
  ): Promise<MonitoringAllowlistEntryResponse[]> {
    return [...this.entries.values()]
      .filter(
        (entry) =>
          entry.workspaceId === workspaceId &&
          (workId === undefined ||
            entry.workId === undefined ||
            entry.workId === workId),
      )
      .sort(
        (left, right) =>
          left.domain.localeCompare(right.domain) ||
          left.id.localeCompare(right.id),
      )
      .map((entry) => structuredClone(entry));
  }

  async findById(
    workspaceId: string,
    entryId: string,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    const entry = this.entries.get(entryId);

    return entry?.workspaceId === workspaceId
      ? structuredClone(entry)
      : null;
  }

  async save(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<SaveMonitoringAllowlistEntryResult> {
    const existing = [...this.entries.values()].find(
      (candidate) =>
        candidate.workspaceId === entry.workspaceId &&
        candidate.workId === entry.workId &&
        candidate.domain === entry.domain &&
        candidate.includeSubdomains === entry.includeSubdomains,
    );

    if (existing) {
      return {
        created: false,
        entry: structuredClone(existing),
      };
    }

    this.entries.set(entry.id, structuredClone(entry));
    return {
      created: true,
      entry: structuredClone(entry),
    };
  }

  async update(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    const current = this.entries.get(entry.id);

    if (
      !current ||
      current.workspaceId !== entry.workspaceId
    ) {
      return null;
    }

    const duplicate = [...this.entries.values()].find(
      (candidate) =>
        candidate.id !== entry.id &&
        candidate.workspaceId === entry.workspaceId &&
        candidate.workId === entry.workId &&
        candidate.domain === entry.domain &&
        candidate.includeSubdomains === entry.includeSubdomains,
    );

    if (duplicate) {
      throw new DomainConflictError(
        "같은 범위의 허용 규칙이 이미 있습니다.",
      );
    }

    this.entries.set(entry.id, structuredClone(entry));
    return structuredClone(entry);
  }
}
