import type {
  SubjectActivityDisclosureRecord,
  SubjectActivityDisclosureRepository,
  SubjectActivityRawWorkspaceFacts,
} from "@artist-guild/domain";
import type { SubjectActivityDisclosureResponse } from "@artist-guild/contracts";
import type { Pool, QueryResultRow } from "pg";

import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface WorkFactRow extends QueryResultRow {
  changed_at: Date | string;
  changed_by_subject: string;
  created_at: Date | string;
  created_by_subject: string;
  revision_number: number;
  work_id: string;
  workspace_id: string;
}

interface LicenseFactRow extends QueryResultRow {
  accepted_at: Date | string;
  acceptance_method: "clickwrap" | "external_signature" | "recorded";
  license_id: string;
  work_id: string;
  workspace_id: string;
}

interface SignatureFactRow extends QueryResultRow {
  completed_at: Date | string;
  completion_proof_id: string;
  envelope_id: string;
  work_id: string;
  workspace_id: string;
}

interface DisclosureRow extends QueryResultRow {
  disclosure_snapshot: SubjectActivityDisclosureResponse;
  revoked_at: Date | string | null;
  token_hash: string;
}

export class PostgresSubjectActivityDisclosureRepository
  implements SubjectActivityDisclosureRepository
{
  constructor(private readonly pool: Pool) {}

  async collectWorkspaceFacts(
    workspaceId: string,
    subject: string,
  ): Promise<SubjectActivityRawWorkspaceFacts> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const workResult = await client.query<WorkFactRow>(`
          SELECT
            work.workspace_id,
            work.id AS work_id,
            work.created_by_subject,
            work.created_at,
            revision.revision_number,
            revision.changed_by_subject,
            revision.changed_at
          FROM works work
          INNER JOIN work_metadata_revisions revision
            ON revision.workspace_id = work.workspace_id
           AND revision.work_id = work.id
          WHERE work.workspace_id = $1
            AND work.created_by_subject = $2
            AND revision.changed_by_subject = $2
          ORDER BY work.created_at ASC, work.id ASC, revision.revision_number ASC
        `, [workspaceId, subject]);
      const licenseResult = await client.query<LicenseFactRow>(`
          SELECT
            license.workspace_id,
            license.id AS license_id,
            license.work_id,
            license.accepted_at,
            CASE
              WHEN EXISTS (
                SELECT 1 FROM license_signature_envelopes envelope
                WHERE envelope.workspace_id = license.workspace_id
                  AND envelope.license_id = license.id
                  AND envelope.status = 'completed'
                  AND envelope.created_by_subject = $2
              ) THEN 'external_signature'
              WHEN EXISTS (
                SELECT 1 FROM license_acceptance_sessions session
                WHERE session.workspace_id = license.workspace_id
                  AND session.license_id = license.id
                  AND session.status = 'accepted'
              ) THEN 'clickwrap'
              ELSE 'recorded'
            END AS acceptance_method
          FROM licenses license
          INNER JOIN works work
            ON work.workspace_id = license.workspace_id
           AND work.id = license.work_id
          WHERE license.workspace_id = $1
            AND license.created_by_subject = $2
            AND work.created_by_subject = $2
            AND license.status = 'accepted'
            AND license.accepted_at IS NOT NULL
          ORDER BY license.accepted_at ASC, license.id ASC
        `, [workspaceId, subject]);
      const signatureResult = await client.query<SignatureFactRow>(`
          SELECT
            envelope.workspace_id,
            envelope.id AS envelope_id,
            license.work_id,
            envelope.completed_at,
            envelope.completion_proof_id
          FROM license_signature_envelopes envelope
          INNER JOIN licenses license
            ON license.workspace_id = envelope.workspace_id
           AND license.id = envelope.license_id
          INNER JOIN works work
            ON work.workspace_id = license.workspace_id
           AND work.id = license.work_id
          WHERE envelope.workspace_id = $1
            AND envelope.created_by_subject = $2
            AND license.created_by_subject = $2
            AND work.created_by_subject = $2
            AND envelope.status = 'completed'
            AND envelope.completed_at IS NOT NULL
            AND envelope.completion_proof_id IS NOT NULL
          ORDER BY envelope.completed_at ASC, envelope.id ASC
        `, [workspaceId, subject]);
      const works = new Map<string, SubjectActivityRawWorkspaceFacts["workRegistrations"][number]>();
      for (const row of workResult.rows) {
        const work = works.get(row.work_id) ?? {
          createdAt: toIsoString(row.created_at),
          createdBySubject: row.created_by_subject,
          revisions: [],
          workId: row.work_id,
          workspaceId: row.workspace_id,
        };
        work.revisions.push({
          changedAt: toIsoString(row.changed_at),
          changedBySubject: row.changed_by_subject,
          revisionNumber: row.revision_number,
        });
        works.set(row.work_id, work);
      }
      return {
        licenseAcceptances: licenseResult.rows.map((row) => ({
          acceptedAt: toIsoString(row.accepted_at),
          acceptanceMethod: row.acceptance_method,
          licenseId: row.license_id,
          workId: row.work_id,
          workspaceId: row.workspace_id,
        })),
        signatureCompletions: signatureResult.rows.map((row) => ({
          completedAt: toIsoString(row.completed_at),
          completionProofId: row.completion_proof_id,
          envelopeId: row.envelope_id,
          workId: row.work_id,
          workspaceId: row.workspace_id,
        })),
        workRegistrations: [...works.values()],
      };
    });
  }

  async create(record: SubjectActivityDisclosureRecord): Promise<void> {
    const disclosure = record.disclosure;
    await this.pool.query(`
      INSERT INTO subject_activity_disclosures (
        id, applicant_issuer, applicant_subject,
        reviewer_issuer, reviewer_subject, purpose, consent_version,
        token_hash, disclosure_snapshot, issued_at, expires_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    `, [
      disclosure.id,
      disclosure.applicant.issuer,
      disclosure.applicant.subject,
      disclosure.reviewer.issuer,
      disclosure.reviewer.subject,
      disclosure.purpose,
      disclosure.consent.version,
      record.tokenHash,
      disclosure,
      disclosure.issuedAt,
      disclosure.expiresAt,
    ]);
  }

  async findById(id: string): Promise<SubjectActivityDisclosureRecord | null> {
    const result = await this.pool.query<DisclosureRow>(`
      SELECT disclosure.disclosure_snapshot, disclosure.token_hash,
        revocation.revoked_at
      FROM subject_activity_disclosures disclosure
      LEFT JOIN subject_activity_disclosure_revocations revocation
        ON revocation.disclosure_id = disclosure.id
      WHERE disclosure.id = $1
    `, [id]);
    return result.rows[0] ? mapRecord(result.rows[0]) : null;
  }

  async listByApplicant(issuer: string, subject: string) {
    const result = await this.pool.query<{
      expires_at: Date | string;
      id: string;
      issued_at: Date | string;
      purpose: "ans_certification";
      reviewer_issuer: string;
      reviewer_subject: string;
      revoked_at: Date | string | null;
      status: "active" | "expired" | "revoked";
    }>(`
      SELECT disclosure.id, disclosure.purpose,
        disclosure.reviewer_issuer, disclosure.reviewer_subject,
        disclosure.issued_at, disclosure.expires_at, revocation.revoked_at,
        CASE
          WHEN revocation.disclosure_id IS NOT NULL THEN 'revoked'
          WHEN disclosure.expires_at <= now() THEN 'expired'
          ELSE 'active'
        END AS status
      FROM subject_activity_disclosures disclosure
      LEFT JOIN subject_activity_disclosure_revocations revocation
        ON revocation.disclosure_id = disclosure.id
      WHERE disclosure.applicant_issuer = $1
        AND disclosure.applicant_subject = $2
      ORDER BY disclosure.issued_at DESC, disclosure.id DESC
    `, [issuer, subject]);
    return result.rows.map((row) => ({
      expiresAt: toIsoString(row.expires_at),
      id: row.id,
      issuedAt: toIsoString(row.issued_at),
      purpose: row.purpose,
      reviewer: {
        issuer: row.reviewer_issuer,
        subject: row.reviewer_subject,
      },
      ...(row.revoked_at ? { revokedAt: toIsoString(row.revoked_at) } : {}),
      status: row.status,
    }));
  }

  async revoke(input: {
    id: string;
    issuer: string;
    revokedAt: string;
    subject: string;
  }): Promise<SubjectActivityDisclosureRecord | null> {
    await this.pool.query(`
      INSERT INTO subject_activity_disclosure_revocations (
        disclosure_id, revoked_by_issuer, revoked_by_subject, revoked_at
      )
      SELECT id, $2, $3, $4
      FROM subject_activity_disclosures
      WHERE id = $1
        AND applicant_issuer = $2
        AND applicant_subject = $3
      ON CONFLICT (disclosure_id) DO NOTHING
    `, [input.id, input.issuer, input.subject, input.revokedAt]);
    const record = await this.findById(input.id);
    if (
      !record ||
      record.disclosure.applicant.issuer !== input.issuer ||
      record.disclosure.applicant.subject !== input.subject
    ) return null;
    return record;
  }
}

function mapRecord(row: DisclosureRow): SubjectActivityDisclosureRecord {
  return {
    disclosure: {
      ...structuredClone(row.disclosure_snapshot),
      ...(row.revoked_at ? { revokedAt: toIsoString(row.revoked_at) } : {}),
    },
    tokenHash: row.token_hash,
  };
}
