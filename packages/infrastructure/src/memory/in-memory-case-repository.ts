import type { RightsCaseResponse } from "@artist-guild/contracts";
import type { CaseRepository, RightsCase } from "@artist-guild/domain";

export class InMemoryCaseRepository implements CaseRepository {
  private readonly cases = new Map<string, RightsCaseResponse>();

  async findAllByWorkspace(
    workspaceId: string,
  ): Promise<RightsCaseResponse[]> {
    return [...this.cases.values()]
      .filter((rightsCase) => rightsCase.workspaceId === workspaceId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map((rightsCase) => structuredClone(rightsCase));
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
