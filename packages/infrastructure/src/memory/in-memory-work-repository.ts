import type { WorkResponse } from "@artist-guild/contracts";
import type { Work, WorkRepository } from "@artist-guild/domain";

export class InMemoryWorkRepository implements WorkRepository {
  private readonly works = new Map<string, WorkResponse>();

  async findAllByWorkspace(workspaceId: string): Promise<WorkResponse[]> {
    return [...this.works.values()]
      .filter((work) => work.workspaceId === workspaceId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map((work) => structuredClone(work));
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

  async save(work: Work): Promise<void> {
    const snapshot = work.snapshot();
    this.works.set(snapshot.id, snapshot);
  }
}
