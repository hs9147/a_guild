import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  LicenseDocument,
  LicenseDocumentSnapshot,
} from "../model/license-document.js";

export interface LicenseDocumentRepository {
  appendEvent(workspaceId: string, event: OutboxEvent): Promise<void>;
  findAllByLicense(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseDocumentSnapshot[]>;
  findById(
    workspaceId: string,
    documentId: string,
  ): Promise<LicenseDocumentSnapshot | null>;
  findByLicenseRevision(
    workspaceId: string,
    licenseId: string,
    revisionNumber: number,
  ): Promise<LicenseDocumentSnapshot | null>;
  save(
    document: LicenseDocument,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
