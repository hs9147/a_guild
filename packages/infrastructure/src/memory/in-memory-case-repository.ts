import type { RightsCaseResponse } from "@artist-guild/contracts";
import type { CaseRepository, RightsCase } from "@artist-guild/domain";

export class InMemoryCaseRepository implements CaseRepository {
  private readonly cases = new Map<string, RightsCaseResponse>();

  async findAllByWorkspace(
    workspaceId: string,
  ): Promise<RightsCaseResponse[]> {
    return [...this.cases.values()]
      .filter((rightsCase) => rightsCase.workspaceId === workspaceId)
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) ||
          right.id.localeCompare(left.id),
      )
      .map((rightsCase) => structuredClone(rightsCase));
  }

  async findPageByWorkspace(input: {
    after?: { id: string; updatedAt: string };
    limit: number;
    workspaceId: string;
  }): Promise<RightsCaseResponse[]> {
    const items = await this.findAllByWorkspace(input.workspaceId);
    const filtered = input.after
      ? items.filter(
          (item) =>
            item.updatedAt < input.after!.updatedAt ||
            (item.updatedAt === input.after!.updatedAt &&
              item.id < input.after!.id),
        )
      : items;
    return filtered.slice(0, input.limit);
  }

  async findByDetectionId(
    workspaceId: string,
    detectionId: string,
  ): Promise<RightsCaseResponse | null> {
    const rightsCase = [...this.cases.values()].find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.detectionId === detectionId,
    );

    return rightsCase ? structuredClone(rightsCase) : null;
  }

  async findById(
    workspaceId: string,
    caseId: string,
  ): Promise<RightsCaseResponse | null> {
    const rightsCase = this.cases.get(caseId);

    if (!rightsCase || rightsCase.workspaceId !== workspaceId) {
      return null;
    }

    return structuredClone(rightsCase);
  }

  async save(rightsCase: RightsCase): Promise<void> {
    const snapshot = rightsCase.snapshot();
    this.cases.set(snapshot.id, snapshot);
  }
}
