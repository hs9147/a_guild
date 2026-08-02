import type {
  EvidencePackage,
  EvidencePackageRepository,
  EvidencePackageSnapshot,
} from "@artist-guild/domain";

export class InMemoryEvidencePackageRepository
  implements EvidencePackageRepository
{
  private readonly packages = new Map<
    string,
    EvidencePackageSnapshot
  >();

  async appendEvent(): Promise<void> {}

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<EvidencePackageSnapshot[]> {
    return [...this.packages.values()]
      .filter(
        (item) =>
          item.workspaceId === workspaceId && item.caseId === caseId,
      )
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )
      .map((item) => structuredClone(item));
  }

  async findById(
    workspaceId: string,
    packageId: string,
  ): Promise<EvidencePackageSnapshot | null> {
    const item = this.packages.get(packageId);

    return item?.workspaceId === workspaceId
      ? structuredClone(item)
      : null;
  }

  async save(evidencePackage: EvidencePackage): Promise<void> {
    const snapshot = evidencePackage.snapshot();
    this.packages.set(snapshot.id, snapshot);
  }
}
