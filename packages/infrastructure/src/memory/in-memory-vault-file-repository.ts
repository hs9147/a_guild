import type {
  OutboxEvent,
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
      .sort(
        (left, right) =>
          left.versionNumber - right.versionNumber ||
          left.id.localeCompare(right.id),
      )
      .map((file) => structuredClone(file));
  }

  async findPageByWork(input: {
    after?: { id: string; versionNumber: number };
    limit: number;
    workspaceId: string;
    workId: string;
  }): Promise<VaultFileSnapshot[]> {
    const items = await this.findAllByWork(input.workspaceId, input.workId);
    const filtered = input.after
      ? items.filter(
          (item) =>
            item.versionNumber > input.after!.versionNumber ||
            (item.versionNumber === input.after!.versionNumber &&
              item.id > input.after!.id),
        )
      : items;
    return filtered.slice(0, input.limit);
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

  async save(
    file: VaultFile,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = file.snapshot();
    const stored = this.files.get(snapshot.id);
    if (
      stored &&
      !events.some(
        (event) => event.type === "vault.file.visibility.changed",
      )
    ) {
      snapshot.visibility = stored.visibility ?? "monitoring";
      snapshot.visibilityChangedAt =
        stored.visibilityChangedAt ?? stored.createdAt;
      snapshot.visibilityChangedBySubject =
        stored.visibilityChangedBySubject ?? "legacy-migration";
      if (stored.updatedAt > snapshot.updatedAt) {
        snapshot.updatedAt = stored.updatedAt;
      }
    }
    this.files.set(snapshot.id, snapshot);
  }
}
