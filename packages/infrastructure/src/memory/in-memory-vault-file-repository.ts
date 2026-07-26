import type {
  VaultFile,
  VaultFileRepository,
  VaultFileSnapshot,
} from "@artist-guild/domain";

export class InMemoryVaultFileRepository
  implements VaultFileRepository
{
  private readonly files = new Map<string, VaultFileSnapshot>();

  async findAllByWork(
    workspaceId: string,
    workId: string,
  ): Promise<VaultFileSnapshot[]> {
    return [...this.files.values()]
      .filter(
        (file) =>
          file.workspaceId === workspaceId && file.workId === workId,
      )
      .sort((left, right) => left.versionNumber - right.versionNumber)
      .map((file) => structuredClone(file));
  }

  async findById(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileSnapshot | null> {
    const file = this.files.get(fileId);

    if (!file || file.workspaceId !== workspaceId) {
      return null;
    }

    return structuredClone(file);
  }

  async nextVersionNumber(
    workspaceId: string,
    workId: string,
  ): Promise<number> {
    const versions = [...this.files.values()]
      .filter(
        (file) =>
          file.workspaceId === workspaceId && file.workId === workId,
      )
      .map((file) => file.versionNumber);

    return Math.max(0, ...versions) + 1;
  }

  async save(file: VaultFile): Promise<void> {
    const snapshot = file.snapshot();
    this.files.set(snapshot.id, snapshot);
  }
}
