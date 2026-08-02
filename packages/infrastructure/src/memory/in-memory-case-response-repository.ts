import type {
  CaseResponse,
  CaseResponseRepository,
  CaseResponseSnapshot,
} from "@artist-guild/domain";

export class InMemoryCaseResponseRepository
  implements CaseResponseRepository
{
  private readonly responses = new Map<string, CaseResponseSnapshot>();

  async create(response: CaseResponse): Promise<void> {
    const snapshot = response.snapshot();
    if (this.responses.has(snapshot.id)) {
      throw new Error("대응 문서 식별자가 이미 존재합니다.");
    }
    this.responses.set(snapshot.id, snapshot);
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseResponseSnapshot[]> {
    return [...this.responses.values()]
      .filter(
        (item) =>
          item.workspaceId === workspaceId && item.caseId === caseId,
      )
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) ||
          right.id.localeCompare(left.id),
      )
      .map((item) => structuredClone(item));
  }

  async findById(
    workspaceId: string,
    responseId: string,
  ): Promise<CaseResponseSnapshot | null> {
    const item = this.responses.get(responseId);
    return item?.workspaceId === workspaceId
      ? structuredClone(item)
      : null;
  }

  async save(response: CaseResponse): Promise<void> {
    const snapshot = response.snapshot();
    if (!this.responses.has(snapshot.id)) {
      throw new Error("대응 문서 저장 대상을 찾을 수 없습니다.");
    }
    this.responses.set(snapshot.id, snapshot);
  }
}
