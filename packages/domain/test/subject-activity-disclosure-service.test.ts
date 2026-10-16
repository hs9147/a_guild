import {
  SubjectActivityDisclosureService,
  type SubjectActivityDisclosureRecord,
  type SubjectActivityDisclosureRepository,
  type SubjectActivityRawWorkspaceFacts,
} from "../src/index.js";
import { describe, expect, it } from "vitest";

const TOKEN = "a".repeat(43);

describe("SubjectActivityDisclosureService", () => {
  it("freezes only server-recorded applicant facts for one named reviewer", async () => {
    let stored: SubjectActivityDisclosureRecord | undefined;
    const raw: SubjectActivityRawWorkspaceFacts = {
      licenseAcceptances: [{
        acceptedAt: "2026-08-20T00:00:00.000Z",
        acceptanceMethod: "clickwrap",
        licenseId: "license-secret-id",
        workId: "work-secret-id",
        workspaceId: "workspace-secret-id",
      }],
      signatureCompletions: [{
        completedAt: "2026-08-21T00:00:00.000Z",
        completionProofId: "provider-proof-secret",
        envelopeId: "envelope-secret-id",
        workId: "work-secret-id",
        workspaceId: "workspace-secret-id",
      }],
      workRegistrations: [{
        createdAt: "2026-08-01T00:00:00.000Z",
        createdBySubject: "artist-sub",
        revisions: [
          {
            changedAt: "2026-08-01T00:00:00.000Z",
            changedBySubject: "artist-sub",
            revisionNumber: 1,
          },
          {
            changedAt: "2026-08-02T00:00:00.000Z",
            changedBySubject: "collaborator-sub",
            revisionNumber: 2,
          },
        ],
        workId: "work-secret-id",
        workspaceId: "workspace-secret-id",
      }],
    };
    Object.assign(raw.workRegistrations[0]!, {
      medium: "music",
      contributors: [{ displayName: "unverified-contributor", role: "composer" }],
    });
    const repository = {
      collectWorkspaceFacts: async () => raw,
      create: async (record: SubjectActivityDisclosureRecord) => {
        stored = structuredClone(record);
      },
      findById: async () => stored ? structuredClone(stored) : null,
      listByApplicant: async () => [],
      revoke: async () => null,
    } satisfies SubjectActivityDisclosureRepository;
    const service = new SubjectActivityDisclosureService(
      repository,
      {
        listForSubject: async () => [{
          membership: {
            createdAt: "2026-08-01T00:00:00.000Z",
            role: "owner",
            subject: "artist-sub",
            updatedAt: "2026-08-01T00:00:00.000Z",
            workspaceId: "workspace-secret-id",
          },
          workspace: {
            createdAt: "2026-08-01T00:00:00.000Z",
            createdBySubject: "artist-sub",
            id: "workspace-secret-id",
            name: "private workspace name",
            status: "active",
            updatedAt: "2026-08-01T00:00:00.000Z",
          },
        }],
      },
      {
        clock: { now: () => new Date("2026-08-24T00:00:00.000Z") },
        ids: { next: () => "disclosure-1" },
      },
      { tokenGenerator: () => TOKEN },
    );

    const created = await service.create({
      applicantIssuer: "https://issuer.example.test",
      applicantSubject: "artist-sub",
      consentAcknowledged: true,
      purpose: "ans_certification",
      reviewerIssuer: "https://issuer.example.test",
      reviewerSubject: "ethos-reviewer",
    });
    const serialized = JSON.stringify(created.disclosure);

    expect(created.accessToken).toBe(TOKEN);
    expect(created.disclosure.facts).toMatchObject({
      licenseAcceptances: [{ acceptanceMethod: "clickwrap" }],
      signatureCompletions: [{
        completionProofSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      }],
      workRegistrations: [{
        createdBySubject: "artist-sub",
        registeredAt: "2026-08-01T00:00:00.000Z",
        revisions: [{ changedBySubject: "artist-sub", revisionNumber: 1 }],
      }],
    });
    for (const excluded of [
      "authoredAt",
      "firstPublishedAt",
      "publicationUrls",
      "contributors",
      "medium",
      "unverified-contributor",
      "private workspace name",
      "work-secret-id",
      "license-secret-id",
      "provider-proof-secret",
      "collaborator-sub",
    ]) {
      expect(serialized).not.toContain(excluded);
    }
    await expect(service.getForReviewer({
      accessToken: TOKEN,
      id: "disclosure-1",
      reviewerIssuer: "https://issuer.example.test",
      reviewerSubject: "different-reviewer",
    })).rejects.toThrow(/지정된 심사자/u);
    await expect(service.getForReviewer({
      accessToken: TOKEN,
      id: "disclosure-1",
      reviewerIssuer: "https://issuer.example.test",
      reviewerSubject: "ethos-reviewer",
    })).resolves.toEqual(created.disclosure);
  });

  it("rejects missing consent, self-review, and unsupported purpose", async () => {
    const repository = {
      collectWorkspaceFacts: async () => ({
        licenseAcceptances: [], signatureCompletions: [], workRegistrations: [],
      }),
      create: async () => undefined,
      findById: async () => null,
      listByApplicant: async () => [],
      revoke: async () => null,
    } satisfies SubjectActivityDisclosureRepository;
    const service = new SubjectActivityDisclosureService(
      repository,
      { listForSubject: async () => [] },
      {
        clock: { now: () => new Date("2026-08-24T00:00:00.000Z") },
        ids: { next: () => "disclosure-2" },
      },
      { tokenGenerator: () => TOKEN },
    );
    await expect(service.create({
      applicantSubject: "artist",
      consentAcknowledged: false as unknown as true,
      purpose: "ans_certification",
      reviewerIssuer: "urn:artist-guild:development",
      reviewerSubject: "reviewer",
    })).rejects.toThrow(/명시적으로 동의/u);
    await expect(service.create({
      applicantSubject: "same-subject",
      consentAcknowledged: true,
      purpose: "ans_certification",
      reviewerIssuer: "urn:artist-guild:development",
      reviewerSubject: "same-subject",
    })).rejects.toThrow(/다른 심사자/u);
    await expect(service.create({
      applicantSubject: "artist",
      consentAcknowledged: true,
      purpose: "unsupported" as "ans_certification",
      reviewerIssuer: "urn:artist-guild:development",
      reviewerSubject: "reviewer",
    })).rejects.toThrow(/지원하지 않는/u);
  });
});
