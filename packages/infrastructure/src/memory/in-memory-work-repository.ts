import type { WorkResponse } from "@artist-guild/contracts";
import type {
  OutboxEvent,
  Work,
  WorkRepository,
} from "@artist-guild/domain";

export class InMemoryWorkRepository implements WorkRepository {
  private readonly works = new Map<string, WorkResponse>();

  async findAllByWorkspace(workspaceId: string): Promise<WorkResponse[]> {
    return [...this.works.values()]
      .filter((work) => work.workspaceId === workspaceId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map((work) => structuredClone(work));
  }
  async findPageByWorkspace(input: { after?: { id: string; updatedAt: string }; limit: number; workspaceId: string }): Promise<WorkResponse[]> {
    const items = await this.findAllByWorkspace(input.workspaceId);
    const filtered = input.after ? items.filter((item) => item.updatedAt < input.after!.updatedAt || (item.updatedAt === input.after!.updatedAt && item.id < input.after!.id)) : items;
    return filtered.slice(0, input.limit);
  }

  async findById(
    workspaceId: string,
    id: string,
  ): Promise<WorkResponse | null> {
    const work = this.works.get(id);

    if (!work || work.workspaceId !== workspaceId) {
      return null;
    }

    return structuredClone(work);
  }

  async save(
    work: Work,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = work.snapshot();
    const stored = this.works.get(snapshot.id);
    if (
      stored &&
      !events.some((event) => event.type === "work.monitoring.configured")
    ) {
      snapshot.monitoringEnabled = stored.monitoringEnabled ?? true;
      snapshot.monitoringIntervalMinutes =
        stored.monitoringIntervalMinutes ?? 24 * 60;
      snapshot.monitoringConfigurationChangedAt =
        stored.monitoringConfigurationChangedAt ?? stored.createdAt;
      snapshot.monitoringConfigurationChangedBySubject =
        stored.monitoringConfigurationChangedBySubject ??
        stored.createdBySubject ??
        "legacy-migration";
      if (stored.updatedAt > snapshot.updatedAt) {
        snapshot.updatedAt = stored.updatedAt;
      }
    }
    this.works.set(snapshot.id, snapshot);
  }
}
