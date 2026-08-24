import type {
  SubjectActivityDisclosureResponse,
  SubjectActivityDisclosureSummaryResponse,
} from "@artist-guild/contracts";

export interface SubjectActivityRawWorkspaceFacts {
  licenseAcceptances: Array<{
    acceptedAt: string;
    acceptanceMethod: "clickwrap" | "external_signature" | "recorded";
    licenseId: string;
    workId: string;
    workspaceId: string;
  }>;
  signatureCompletions: Array<{
    completedAt: string;
    completionProofId: string;
    envelopeId: string;
    workId: string;
    workspaceId: string;
  }>;
  workRegistrations: Array<{
    createdAt: string;
    createdBySubject: string;
    revisions: Array<{
      changedAt: string;
      changedBySubject: string;
      revisionNumber: number;
    }>;
    workId: string;
    workspaceId: string;
  }>;
}

export interface SubjectActivityDisclosureRecord {
  disclosure: SubjectActivityDisclosureResponse;
  tokenHash: string;
}

export interface SubjectActivityDisclosureRepository {
  collectWorkspaceFacts(
    workspaceId: string,
    subject: string,
  ): Promise<SubjectActivityRawWorkspaceFacts>;
  create(record: SubjectActivityDisclosureRecord): Promise<void>;
  findById(id: string): Promise<SubjectActivityDisclosureRecord | null>;
  listByApplicant(
    issuer: string,
    subject: string,
  ): Promise<SubjectActivityDisclosureSummaryResponse[]>;
  revoke(input: {
    id: string;
    issuer: string;
    revokedAt: string;
    subject: string;
  }): Promise<SubjectActivityDisclosureRecord | null>;
}
