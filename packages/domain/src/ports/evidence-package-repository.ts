import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  EvidencePackage,
  EvidencePackageSnapshot,
} from "../model/evidence-package.js";

export interface EvidencePackageRepository {
  appendEvent(workspaceId: string, event: OutboxEvent): Promise<void>;
  findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<EvidencePackageSnapshot[]>;
  findById(
    workspaceId: string,
    packageId: string,
  ): Promise<EvidencePackageSnapshot | null>;
  save(
    evidencePackage: EvidencePackage,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
