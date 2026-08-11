import type {
  License,
  LicenseRepository,
  LicenseRenewalResolution,
  LicenseSnapshot,
} from "@artist-guild/domain";

export class InMemoryLicenseRepository implements LicenseRepository {
  private readonly licenses = new Map<string, LicenseSnapshot>();

  async findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<LicenseSnapshot[]> {
    return [...this.licenses.values()]
      .filter(
        (license) =>
          license.workspaceId === workspaceId &&
          (workId === undefined || license.workId === workId),
      )
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) ||
          right.id.localeCompare(left.id),
      )
      .map((license) => structuredClone(license));
  }

  async findById(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseSnapshot | null> {
    const license = this.licenses.get(licenseId);

    return license?.workspaceId === workspaceId
      ? structuredClone(license)
      : null;
  }

  async findRenewalResolutions(
    workspaceId: string,
    licenseIds: readonly string[],
  ): Promise<LicenseRenewalResolution[]> {
    const requested = new Set(licenseIds);
    const workspaceLicenses = [...this.licenses.values()].filter(
      (license) => license.workspaceId === workspaceId,
    );
    return workspaceLicenses
      .filter((source) => requested.has(source.id))
      .flatMap((source) => {
        const successor = workspaceLicenses
          .filter(
            (candidate) =>
              candidate.renewalRootLicenseId ===
                source.renewalRootLicenseId &&
              candidate.revisionNumber > source.revisionNumber &&
              candidate.acceptedAt !== undefined,
          )
          .sort(
            (left, right) =>
              left.revisionNumber - right.revisionNumber,
          )[0];
        return successor?.acceptedAt
          ? [
              {
                acceptedAt: successor.acceptedAt,
                licenseId: source.id,
                resolvedByLicenseId: successor.id,
              },
            ]
          : [];
      });
  }

  async findRenewalChain(
    workspaceId: string,
    renewalRootLicenseId: string,
  ): Promise<LicenseSnapshot[]> {
    return [...this.licenses.values()]
      .filter(
        (license) =>
          license.workspaceId === workspaceId &&
          license.renewalRootLicenseId === renewalRootLicenseId,
      )
      .sort((left, right) => left.revisionNumber - right.revisionNumber)
      .map((license) => structuredClone(license));
  }

  async save(license: License): Promise<void> {
    const snapshot = license.snapshot();
    this.licenses.set(snapshot.id, snapshot);
  }
}
