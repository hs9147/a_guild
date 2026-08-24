import type {
  LicenseAcceptanceSessionRepository,
  LicenseRepository,
  LicenseSignatureEnvelopeRepository,
  SubjectActivityDisclosureRecord,
  SubjectActivityDisclosureRepository,
  SubjectActivityRawWorkspaceFacts,
  WorkRepository,
} from "@artist-guild/domain";

export class InMemorySubjectActivityDisclosureRepository
  implements SubjectActivityDisclosureRepository
{
  private readonly records = new Map<string, SubjectActivityDisclosureRecord>();

  constructor(
    private readonly works: WorkRepository,
    private readonly licenses: LicenseRepository,
    private readonly acceptances: LicenseAcceptanceSessionRepository,
    private readonly signatures: LicenseSignatureEnvelopeRepository,
  ) {}

  async collectWorkspaceFacts(
    workspaceId: string,
    subject: string,
  ): Promise<SubjectActivityRawWorkspaceFacts> {
    const works = (await this.works.findAllByWorkspace(workspaceId)).filter(
      (work) => work.createdBySubject === subject,
    );
    const result: SubjectActivityRawWorkspaceFacts = {
      licenseAcceptances: [],
      signatureCompletions: [],
      workRegistrations: works.map((work) => ({
        createdAt: work.createdAt,
        createdBySubject: subject,
        revisions: work.revisions
          .filter((revision) => revision.changedBySubject === subject)
          .map((revision) => ({
            changedAt: revision.changedAt,
            changedBySubject: revision.changedBySubject,
            revisionNumber: revision.revisionNumber,
          })),
        workId: work.id,
        workspaceId,
      })),
    };
    for (const work of works) {
      const licenses = await this.licenses.findAllByWorkspace(
        workspaceId,
        work.id,
      );
      for (const license of licenses.filter(
        (item) =>
          item.createdBySubject === subject &&
          item.status === "accepted" &&
          item.acceptedAt,
      )) {
        const signatures = await this.signatures.findAllByLicense(
          workspaceId,
          license.id,
        );
        const completedSignature = signatures.find(
          (signature) =>
            signature.createdBySubject === subject &&
            signature.status === "completed" &&
            signature.completedAt &&
            signature.completionProofId,
        );
        const sessions = await this.acceptances.findAllByLicense(
          workspaceId,
          license.id,
        );
        result.licenseAcceptances.push({
          acceptedAt: license.acceptedAt!,
          acceptanceMethod: completedSignature
            ? "external_signature"
            : sessions.some((session) => session.status === "accepted")
              ? "clickwrap"
              : "recorded",
          licenseId: license.id,
          workId: work.id,
          workspaceId,
        });
        for (const signature of signatures) {
          if (
            signature.createdBySubject === subject &&
            signature.status === "completed" &&
            signature.completedAt &&
            signature.completionProofId
          ) {
            result.signatureCompletions.push({
              completedAt: signature.completedAt,
              completionProofId: signature.completionProofId,
              envelopeId: signature.id,
              workId: work.id,
              workspaceId,
            });
          }
        }
      }
    }
    return result;
  }

  async create(record: SubjectActivityDisclosureRecord): Promise<void> {
    if (this.records.has(record.disclosure.id)) {
      throw new Error("duplicate subject activity disclosure");
    }
    this.records.set(record.disclosure.id, structuredClone(record));
  }

  async findById(id: string): Promise<SubjectActivityDisclosureRecord | null> {
    const record = this.records.get(id);
    return record ? structuredClone(record) : null;
  }

  async listByApplicant(issuer: string, subject: string) {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.disclosure.applicant.issuer === issuer &&
          record.disclosure.applicant.subject === subject,
      )
      .sort((left, right) =>
        right.disclosure.issuedAt.localeCompare(left.disclosure.issuedAt),
      )
      .map((record) => summary(record.disclosure, new Date()));
  }

  async revoke(input: {
    id: string;
    issuer: string;
    revokedAt: string;
    subject: string;
  }): Promise<SubjectActivityDisclosureRecord | null> {
    const record = this.records.get(input.id);
    if (
      !record ||
      record.disclosure.applicant.issuer !== input.issuer ||
      record.disclosure.applicant.subject !== input.subject
    ) return null;
    record.disclosure.revokedAt ??= input.revokedAt;
    return structuredClone(record);
  }
}

function summary(
  disclosure: SubjectActivityDisclosureRecord["disclosure"],
  now: Date,
) {
  return {
    expiresAt: disclosure.expiresAt,
    id: disclosure.id,
    issuedAt: disclosure.issuedAt,
    purpose: disclosure.purpose,
    reviewer: structuredClone(disclosure.reviewer),
    ...(disclosure.revokedAt ? { revokedAt: disclosure.revokedAt } : {}),
    status: disclosure.revokedAt
      ? "revoked" as const
      : disclosure.expiresAt <= now.toISOString()
        ? "expired" as const
        : "active" as const,
  };
}
