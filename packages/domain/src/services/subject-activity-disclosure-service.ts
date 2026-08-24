import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type {
  CreateSubjectActivityDisclosureResponse,
  SubjectActivityDisclosureResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  SubjectActivityDisclosureRepository,
  SubjectActivityRawWorkspaceFacts,
} from "../ports/subject-activity-disclosure-repository.js";
import type { WorkspaceService } from "./workspace-service.js";

const CONSENT_VERSION = "artist-guild-ans-activity-disclosure-v1" as const;
const DEVELOPMENT_ISSUER = "urn:artist-guild:development";

export interface SubjectActivityDisclosureServiceOptions {
  maximumTtlMs?: number;
  tokenGenerator?: () => string;
}

export class SubjectActivityDisclosureService {
  private readonly maximumTtlMs: number;
  private readonly tokenGenerator: () => string;

  constructor(
    private readonly repository: SubjectActivityDisclosureRepository,
    private readonly workspaces: Pick<WorkspaceService, "listForSubject">,
    private readonly dependencies: WorkDependencies,
    options: SubjectActivityDisclosureServiceOptions = {},
  ) {
    this.maximumTtlMs = options.maximumTtlMs ?? 7 * 86_400_000;
    if (
      !Number.isSafeInteger(this.maximumTtlMs) ||
      this.maximumTtlMs < 60_000 ||
      this.maximumTtlMs > 30 * 86_400_000
    ) {
      throw new Error("활동 사실 공개 최대 유효기간이 올바르지 않습니다.");
    }
    this.tokenGenerator =
      options.tokenGenerator ?? (() => randomBytes(32).toString("base64url"));
  }

  async create(input: {
    applicantIssuer?: string;
    applicantSubject: string;
    consentAcknowledged: true;
    expiresInSeconds?: number;
    purpose: "ans_certification";
    reviewerIssuer: string;
    reviewerSubject: string;
  }): Promise<CreateSubjectActivityDisclosureResponse> {
    if (input.consentAcknowledged !== true) {
      throw new DomainValidationError("활동 사실 공개에 명시적으로 동의해야 합니다.");
    }
    if (input.purpose !== "ans_certification") {
      throw new DomainValidationError("지원하지 않는 활동 사실 공개 목적입니다.");
    }
    const applicant = {
      issuer: identityIssuer(input.applicantIssuer),
      subject: identitySubject(input.applicantSubject, "신청자"),
    };
    const reviewer = {
      issuer: identityIssuer(input.reviewerIssuer),
      subject: identitySubject(input.reviewerSubject, "심사자"),
    };
    if (
      applicant.issuer === reviewer.issuer &&
      applicant.subject === reviewer.subject
    ) {
      throw new DomainValidationError("신청자와 다른 심사자를 지정해야 합니다.");
    }
    const issuedAt = this.dependencies.clock.now();
    const expiresAt = new Date(
      issuedAt.getTime() + ttl(input.expiresInSeconds, this.maximumTtlMs),
    ).toISOString();
    const accessToken = requiredToken(this.tokenGenerator());
    const memberships = await this.workspaces.listForSubject(applicant.subject);
    const rawFacts: SubjectActivityRawWorkspaceFacts[] = [];
    for (const membership of memberships) {
      if (membership.workspace.status !== "active") continue;
      rawFacts.push(
        await this.repository.collectWorkspaceFacts(
          membership.workspace.id,
          applicant.subject,
        ),
      );
    }
    const disclosure: SubjectActivityDisclosureResponse = {
      applicant,
      consent: {
        acknowledgedAt: issuedAt.toISOString(),
        version: CONSENT_VERSION,
      },
      expiresAt,
      facts: presentFacts(rawFacts, applicant.subject),
      id: this.dependencies.ids.next(),
      issuedAt: issuedAt.toISOString(),
      legalMeaning: "server_recorded_activity_not_rights_ownership",
      purpose: input.purpose,
      reviewer,
      schemaVersion: 1,
    };
    await this.repository.create({
      disclosure,
      tokenHash: sha256(accessToken),
    });
    return { accessToken, disclosure };
  }

  async getForReviewer(input: {
    accessToken: string;
    id: string;
    reviewerIssuer?: string;
    reviewerSubject: string;
  }): Promise<SubjectActivityDisclosureResponse> {
    const record = await this.repository.findById(input.id);
    if (!record) throw new DomainNotFoundError("활동 사실 공개 기록을 찾을 수 없습니다.");
    verifyToken(input.accessToken, record.tokenHash);
    const reviewerIssuer = identityIssuer(input.reviewerIssuer);
    const reviewerSubject = identitySubject(input.reviewerSubject, "심사자");
    if (
      record.disclosure.reviewer.issuer !== reviewerIssuer ||
      record.disclosure.reviewer.subject !== reviewerSubject
    ) {
      throw new DomainForbiddenError("지정된 심사자만 활동 사실을 조회할 수 있습니다.");
    }
    if (record.disclosure.revokedAt) {
      throw new DomainForbiddenError("철회된 활동 사실 공개 기록입니다.");
    }
    if (record.disclosure.expiresAt <= this.dependencies.clock.now().toISOString()) {
      throw new DomainForbiddenError("활동 사실 공개 기록이 만료되었습니다.");
    }
    return structuredClone(record.disclosure);
  }

  list(applicantIssuer: string | undefined, applicantSubject: string) {
    return this.repository.listByApplicant(
      identityIssuer(applicantIssuer),
      identitySubject(applicantSubject, "신청자"),
    );
  }

  async revoke(input: {
    applicantIssuer?: string;
    applicantSubject: string;
    id: string;
  }): Promise<SubjectActivityDisclosureResponse> {
    const result = await this.repository.revoke({
      id: input.id,
      issuer: identityIssuer(input.applicantIssuer),
      revokedAt: this.dependencies.clock.now().toISOString(),
      subject: identitySubject(input.applicantSubject, "신청자"),
    });
    if (!result) {
      throw new DomainNotFoundError("활동 사실 공개 기록을 찾을 수 없습니다.");
    }
    if (!result.disclosure.revokedAt) {
      throw new DomainConflictError("활동 사실 공개 철회가 반영되지 않았습니다.");
    }
    return structuredClone(result.disclosure);
  }
}

export { DEVELOPMENT_ISSUER as SUBJECT_ACTIVITY_DEVELOPMENT_ISSUER };

function presentFacts(
  groups: SubjectActivityRawWorkspaceFacts[],
  applicantSubject: string,
): SubjectActivityDisclosureResponse["facts"] {
  const workRegistrations = groups
    .flatMap((group) => group.workRegistrations)
    .map((work) => ({
      createdBySubject: applicantSubject,
      factId: factId("work", work.workspaceId, work.workId),
      registeredAt: work.createdAt,
      revisions: work.revisions
        .filter((revision) => revision.changedBySubject === applicantSubject)
        .map((revision) => ({
          changedAt: revision.changedAt,
          changedBySubject: applicantSubject,
          revisionNumber: revision.revisionNumber,
        })),
    }))
    .sort((left, right) =>
      left.registeredAt.localeCompare(right.registeredAt) ||
      left.factId.localeCompare(right.factId),
    );
  const knownWorkFacts = new Set(workRegistrations.map((fact) => fact.factId));
  const licenseAcceptances = groups
    .flatMap((group) => group.licenseAcceptances)
    .map((license) => ({
      acceptedAt: license.acceptedAt,
      acceptanceMethod: license.acceptanceMethod,
      factId: factId("license", license.workspaceId, license.licenseId),
      workRegistrationFactId: factId(
        "work",
        license.workspaceId,
        license.workId,
      ),
    }))
    .filter((fact) => knownWorkFacts.has(fact.workRegistrationFactId))
    .sort((left, right) =>
      left.acceptedAt.localeCompare(right.acceptedAt) ||
      left.factId.localeCompare(right.factId),
    );
  const signatureCompletions = groups
    .flatMap((group) => group.signatureCompletions)
    .map((signature) => ({
      completedAt: signature.completedAt,
      completionProofSha256: sha256(signature.completionProofId),
      factId: factId("signature", signature.workspaceId, signature.envelopeId),
      workRegistrationFactId: factId(
        "work",
        signature.workspaceId,
        signature.workId,
      ),
    }))
    .filter((fact) => knownWorkFacts.has(fact.workRegistrationFactId))
    .sort((left, right) =>
      left.completedAt.localeCompare(right.completedAt) ||
      left.factId.localeCompare(right.factId),
    );
  return { licenseAcceptances, signatureCompletions, workRegistrations };
}

function factId(kind: string, workspaceId: string, recordId: string): string {
  return sha256([kind, workspaceId, recordId].join("\u0000"));
}

function identityIssuer(value: string | undefined): string {
  const normalized = value?.trim() || DEVELOPMENT_ISSUER;
  try {
    const url = new URL(normalized);
    if (url.protocol !== "https:" && normalized !== DEVELOPMENT_ISSUER) {
      throw new Error("issuer scheme");
    }
  } catch {
    if (normalized !== DEVELOPMENT_ISSUER) {
      throw new DomainValidationError("OIDC issuer가 올바르지 않습니다.");
    }
  }
  if (normalized.length > 500) {
    throw new DomainValidationError("OIDC issuer가 올바르지 않습니다.");
  }
  return normalized;
}

function identitySubject(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 500) {
    throw new DomainValidationError(`${label} subject가 올바르지 않습니다.`);
  }
  return normalized;
}

function ttl(value: number | undefined, maximumTtlMs: number): number {
  const seconds = value ?? 86_400;
  if (
    !Number.isSafeInteger(seconds) ||
    seconds < 60 ||
    seconds * 1_000 > maximumTtlMs
  ) {
    throw new DomainValidationError("활동 사실 공개 유효기간이 올바르지 않습니다.");
  }
  return seconds * 1_000;
}

function requiredToken(value: string): string {
  const token = value.trim();
  if (!/^[A-Za-z0-9_-]{43,512}$/u.test(token)) {
    throw new Error("활동 사실 공개 토큰 생성기가 올바른 값을 반환하지 않았습니다.");
  }
  return token;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function verifyToken(value: string, expectedHash: string): void {
  const actual = Buffer.from(sha256(value.trim()), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (
    actual.byteLength !== expected.byteLength ||
    !timingSafeEqual(actual, expected)
  ) {
    throw new DomainForbiddenError("활동 사실 공개 토큰이 올바르지 않습니다.");
  }
}
