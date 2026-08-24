import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  VaultFile,
  VaultFileSnapshot,
} from "../model/vault-file.js";

export interface VaultFileRepository {
  findAllByWork(
    workspaceId: string,
    workId: string,
  ): Promise<VaultFileSnapshot[]>;
  findPageByWork(input: {
    after?: { id: string; versionNumber: number };
    limit: number;
    workspaceId: string;
    workId: string;
  }): Promise<VaultFileSnapshot[]>;
  findById(
    workspaceId: string,
    fileId: string,
  ): Promise<VaultFileSnapshot | null>;
  nextVersionNumber(
    workspaceId: string,
    workId: string,
  ): Promise<number>;
  save(
    file: VaultFile,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
