import type {
  LicenseDocument,
  LicenseDocumentRepository,
  LicenseDocumentSnapshot,
} from "@artist-guild/domain";

export class InMemoryLicenseDocumentRepository
  implements LicenseDocumentRepository
{
  private readonly documents = new Map<
    string,
    LicenseDocumentSnapshot
  >();

  async appendEvent(): Promise<void> {}

  async findAllByLicense(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseDocumentSnapshot[]> {
    return [...this.documents.values()]
      .filter(
        (document) =>
          document.workspaceId === workspaceId &&
          document.licenseId === licenseId,
      )
      .sort(
        (left, right) =>
          right.licenseRevisionNumber - left.licenseRevisionNumber ||
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )
      .map((document) => structuredClone(document));
  }

  async findById(
    workspaceId: string,
    documentId: string,
  ): Promise<LicenseDocumentSnapshot | null> {
    const document = this.documents.get(documentId);
    return document?.workspaceId === workspaceId
      ? structuredClone(document)
      : null;
  }

  async findByLicenseRevision(
    workspaceId: string,
    licenseId: string,
    revisionNumber: number,
  ): Promise<LicenseDocumentSnapshot | null> {
    const document = [...this.documents.values()].find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.licenseId === licenseId &&
        candidate.licenseRevisionNumber === revisionNumber,
    );
    return document ? structuredClone(document) : null;
  }

  async save(document: LicenseDocument): Promise<void> {
    const snapshot = document.snapshot();
    const existing = await this.findByLicenseRevision(
      snapshot.workspaceId,
      snapshot.licenseId,
      snapshot.licenseRevisionNumber,
    );
    if (!existing) {
      this.documents.set(snapshot.id, snapshot);
    }
  }
}
