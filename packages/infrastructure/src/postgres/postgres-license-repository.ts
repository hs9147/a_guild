import type {
  License,
  LicenseRepository,
  LicenseRenewalResolution,
  LicenseSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import type {
  LicenseDomainRule,
  LicensePaymentStatus,
  LicenseTerms,
  LicenseUsageType,
} from "@artist-guild/contracts";
import type {
  Pool,
  PoolClient,
  QueryResultRow,
} from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface LicenseRow extends QueryResultRow {
  accepted_at: Date | string | null;
  accepted_by_subject: string | null;
  buyer_email: string | null;
  buyer_name: string;
  created_at: Date | string;
  created_by_subject: string;
  external_reference: string | null;
  id: string;
  issued_at: Date | string | null;
  issued_by_subject: string | null;
  revision_number: number;
  renewed_from_license_id: string | null;
  renewal_root_license_id: string;
  revoked_at: Date | string | null;
  revoked_by_subject: string | null;
  revocation_reason: string | null;
  status: LicenseSnapshot["status"];
  terms: LicenseTermsRow;
  template_id: string | null;
  template_revision_number: number | null;
  updated_at: Date | string;
  valid_from: Date | string;
  valid_until: Date | string;
  work_id: string;
  workspace_id: string;
}

interface LicenseTermsRow {
  allowAiTraining: boolean;
  allowMerchandise: boolean;
  allowModification: boolean;
  allowRedistribution: boolean;
  allowSublicensing: boolean;
  amountMicros: string;
  creditRequired: boolean;
  creditText?: string;
  currency: string;
  exclusive: boolean;
  impressionLimit?: number;
  media: string[];
  paymentStatus: LicensePaymentStatus;
  quantityLimit?: number;
  territories: string[];
  usageType: LicenseUsageType;
}

interface LicenseDomainRow extends QueryResultRow {
  domain: string;
  include_subdomains: boolean;
  license_id: string;
}

interface LicenseRenewalResolutionRow extends QueryResultRow {
  accepted_at: Date | string;
  license_id: string;
  resolved_by_license_id: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  work_id,
  buyer_name,
  buyer_email,
  external_reference,
  status,
  terms,
  template_id,
  template_revision_number,
  valid_from,
  valid_until,
  revision_number,
  renewed_from_license_id,
  renewal_root_license_id,
  created_by_subject,
  issued_at,
  issued_by_subject,
  accepted_at,
  accepted_by_subject,
  revoked_at,
  revoked_by_subject,
  revocation_reason,
  created_at,
  updated_at
`;

export class PostgresLicenseRepository implements LicenseRepository {
  constructor(private readonly pool: Pool) {}

  async findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<LicenseSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<LicenseRow>(
          workId
            ? `
                SELECT ${SELECT_COLUMNS}
                FROM licenses
                WHERE workspace_id = $1 AND work_id = $2
                ORDER BY updated_at DESC, id DESC
              `
            : `
                SELECT ${SELECT_COLUMNS}
                FROM licenses
                WHERE workspace_id = $1
                ORDER BY updated_at DESC, id DESC
              `,
          workId ? [workspaceId, workId] : [workspaceId],
        );
        const domains = await findDomains(
          client,
          workspaceId,
          result.rows.map((row) => row.id),
        );

        return result.rows.map((row) =>
          mapLicense(row, domains.get(row.id) ?? []),
        );
      },
    );
  }

  async findById(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<LicenseRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM licenses
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, licenseId],
        );
        const row = result.rows[0];

        if (!row) {
          return null;
        }

        const domains = await findDomains(client, workspaceId, [row.id]);
        return mapLicense(row, domains.get(row.id) ?? []);
      },
    );
  }

  async findRenewalChain(
    workspaceId: string,
    renewalRootLicenseId: string,
  ): Promise<LicenseSnapshot[]> {
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseRow>(
        `SELECT ${SELECT_COLUMNS}
         FROM licenses
         WHERE workspace_id = $1 AND renewal_root_license_id = $2
         ORDER BY revision_number ASC`,
        [workspaceId, renewalRootLicenseId],
      );
      const domains = await findDomains(
        client,
        workspaceId,
        result.rows.map((row) => row.id),
      );
      return result.rows.map((row) =>
        mapLicense(row, domains.get(row.id) ?? []),
      );
    });
  }

  async findRenewalResolutions(
    workspaceId: string,
    licenseIds: readonly string[],
  ): Promise<LicenseRenewalResolution[]> {
    if (licenseIds.length === 0) return [];
    return withWorkspaceTransaction(this.pool, workspaceId, async (client) => {
      const result = await client.query<LicenseRenewalResolutionRow>(
        `SELECT DISTINCT ON (source.id)
           source.id AS license_id,
           successor.id AS resolved_by_license_id,
           successor.accepted_at
         FROM licenses AS source
         INNER JOIN licenses AS successor
           ON successor.workspace_id = source.workspace_id
          AND successor.renewal_root_license_id = source.renewal_root_license_id
          AND successor.revision_number > source.revision_number
          AND successor.accepted_at IS NOT NULL
         WHERE source.workspace_id = $1
           AND source.id = ANY($2::text[])
         ORDER BY source.id, successor.revision_number`,
        [workspaceId, [...new Set(licenseIds)]],
      );
      return result.rows.map((row) => ({
        acceptedAt: toIsoString(row.accepted_at),
        licenseId: row.license_id,
        resolvedByLicenseId: row.resolved_by_license_id,
      }));
    });
  }

  async save(
    license: License,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = license.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO licenses (
              id,
              workspace_id,
              work_id,
              buyer_name,
              buyer_email,
              external_reference,
              status,
              terms,
              template_id,
              template_revision_number,
              valid_from,
              valid_until,
              revision_number,
              renewed_from_license_id,
              renewal_root_license_id,
              created_by_subject,
              issued_at,
              issued_by_subject,
              accepted_at,
              accepted_by_subject,
              revoked_at,
              revoked_by_subject,
              revocation_reason,
              created_at,
              updated_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12,
              $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23,
              $24, $25
            )
            ON CONFLICT (id) DO UPDATE SET
              status = EXCLUDED.status,
              issued_at = EXCLUDED.issued_at,
              issued_by_subject = EXCLUDED.issued_by_subject,
              accepted_at = EXCLUDED.accepted_at,
              accepted_by_subject = EXCLUDED.accepted_by_subject,
              revoked_at = EXCLUDED.revoked_at,
              revoked_by_subject = EXCLUDED.revoked_by_subject,
              revocation_reason = EXCLUDED.revocation_reason,
              updated_at = EXCLUDED.updated_at
            WHERE licenses.workspace_id = EXCLUDED.workspace_id
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.workId,
            snapshot.buyerName,
            snapshot.buyerEmail ?? null,
            snapshot.externalReference ?? null,
            snapshot.status,
            JSON.stringify(snapshot.terms),
            snapshot.templateId ?? null,
            snapshot.templateRevisionNumber ?? null,
            snapshot.validFrom,
            snapshot.validUntil,
            snapshot.revisionNumber,
            snapshot.renewedFromLicenseId ?? null,
            snapshot.renewalRootLicenseId,
            snapshot.createdBySubject,
            snapshot.issuedAt ?? null,
            snapshot.issuedBySubject ?? null,
            snapshot.acceptedAt ?? null,
            snapshot.acceptedBySubject ?? null,
            snapshot.revokedAt ?? null,
            snapshot.revokedBySubject ?? null,
            snapshot.revocationReason ?? null,
            snapshot.createdAt,
            snapshot.updatedAt,
          ],
        );

        for (const rule of snapshot.domains) {
          await client.query(
            `
              INSERT INTO license_domains (
                workspace_id,
                license_id,
                domain,
                include_subdomains
              )
              VALUES ($1, $2, $3, $4)
              ON CONFLICT DO NOTHING
            `,
            [
              snapshot.workspaceId,
              snapshot.id,
              rule.domain,
              rule.includeSubdomains,
            ],
          );
        }

        await insertOutboxEvents(client, events);
      },
    );
  }
}

async function findDomains(
  client: PoolClient,
  workspaceId: string,
  licenseIds: string[],
): Promise<Map<string, LicenseDomainRule[]>> {
  if (licenseIds.length === 0) {
    return new Map();
  }

  const result = await client.query<LicenseDomainRow>(
    `
      SELECT license_id, domain, include_subdomains
      FROM license_domains
      WHERE workspace_id = $1 AND license_id = ANY($2::text[])
      ORDER BY license_id ASC, domain ASC, include_subdomains ASC
    `,
    [workspaceId, licenseIds],
  );
  const domains = new Map<string, LicenseDomainRule[]>();

  for (const row of result.rows) {
    const rules = domains.get(row.license_id) ?? [];
    rules.push({
      domain: row.domain,
      includeSubdomains: row.include_subdomains,
    });
    domains.set(row.license_id, rules);
  }

  return domains;
}

function mapLicense(
  row: LicenseRow,
  domains: LicenseDomainRule[],
): LicenseSnapshot {
  const snapshot: LicenseSnapshot = {
    buyerName: row.buyer_name,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    domains,
    id: row.id,
    revisionNumber: row.revision_number,
    renewalRootLicenseId: row.renewal_root_license_id,
    status: row.status,
    terms: structuredClone(row.terms) as LicenseTerms,
    updatedAt: toIsoString(row.updated_at),
    validFrom: toIsoString(row.valid_from),
    validUntil: toIsoString(row.valid_until),
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };

  optional(snapshot, "buyerEmail", row.buyer_email);
  optional(snapshot, "externalReference", row.external_reference);
  optional(snapshot, "templateId", row.template_id);
  if (row.template_revision_number) {
    snapshot.templateRevisionNumber = row.template_revision_number;
  }
  optional(snapshot, "renewedFromLicenseId", row.renewed_from_license_id);
  optionalDate(snapshot, "issuedAt", row.issued_at);
  optional(snapshot, "issuedBySubject", row.issued_by_subject);
  optionalDate(snapshot, "acceptedAt", row.accepted_at);
  optional(snapshot, "acceptedBySubject", row.accepted_by_subject);
  optionalDate(snapshot, "revokedAt", row.revoked_at);
  optional(snapshot, "revokedBySubject", row.revoked_by_subject);
  optional(snapshot, "revocationReason", row.revocation_reason);
  return snapshot;
}

function optional<
  TKey extends
    | "buyerEmail"
    | "externalReference"
    | "issuedBySubject"
    | "acceptedBySubject"
    | "revokedBySubject"
    | "revocationReason"
    | "templateId"
    | "renewedFromLicenseId"
>(snapshot: LicenseSnapshot, key: TKey, value: null | string): void {
  if (value) {
    snapshot[key] = value;
  }
}

function optionalDate(
  snapshot: LicenseSnapshot,
  key: "issuedAt" | "acceptedAt" | "revokedAt",
  value: Date | null | string,
): void {
  if (value) {
    snapshot[key] = toIsoString(value);
  }
}
