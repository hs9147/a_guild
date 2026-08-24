import type {
  EvidencePackage,
  EvidencePackageRepository,
  EvidencePackageSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidenceTimestampCertificateStatusProof,
} from "@artist-guild/contracts";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface EvidencePackageRow extends QueryResultRow {
  case_id: string;
  created_at: Date | string;
  created_by_subject: string;
  id: string;
  manifest: EvidenceManifest;
  manifest_sha256: string;
  signature: string;
  signature_algorithm: EvidenceManifestIntegrity["algorithm"];
  signing_key_id: string;
  timestamp_authority: null | string;
  timestamp_commitment_sha256: null | string;
  timestamp_certificate_status: EvidenceTimestampCertificateStatusProof | null;
  timestamp_generated_at: Date | null | string;
  timestamp_policy_oid: null | string;
  timestamp_request: Buffer | null;
  timestamp_request_sha256: null | string;
  timestamp_response: Buffer | null;
  timestamp_response_sha256: null | string;
  timestamp_serial_number: null | string;
  timestamp_verified_at: Date | null | string;
  work_id: string;
  workspace_id: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  case_id,
  work_id,
  manifest,
  manifest_sha256,
  signature_algorithm,
  signing_key_id,
  signature,
  timestamp_authority,
  timestamp_commitment_sha256,
  timestamp_certificate_status,
  timestamp_generated_at,
  timestamp_policy_oid,
  timestamp_serial_number,
  timestamp_request,
  timestamp_request_sha256,
  timestamp_response,
  timestamp_response_sha256,
  timestamp_verified_at,
  created_by_subject,
  created_at
`;

export class PostgresEvidencePackageRepository
  implements EvidencePackageRepository
{
  constructor(private readonly pool: Pool) {}

  async appendEvent(
    workspaceId: string,
    event: OutboxEvent,
  ): Promise<void> {
    await withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => insertOutboxEvents(client, [event]),
    );
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<EvidencePackageSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<EvidencePackageRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM evidence_packages
            WHERE workspace_id = $1 AND case_id = $2
            ORDER BY created_at DESC, id DESC
          `,
          [workspaceId, caseId],
        );
        return result.rows.map(mapEvidencePackage);
      },
    );
  }

  async findById(
    workspaceId: string,
    packageId: string,
  ): Promise<EvidencePackageSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<EvidencePackageRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM evidence_packages
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, packageId],
        );
        return result.rows[0]
          ? mapEvidencePackage(result.rows[0])
          : null;
      },
    );
  }

  async save(
    evidencePackage: EvidencePackage,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = evidencePackage.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        await client.query(
          `
            INSERT INTO evidence_packages (
              id,
              workspace_id,
              case_id,
              work_id,
              manifest,
              manifest_sha256,
              signature_algorithm,
              signing_key_id,
              signature,
              timestamp_authority,
              timestamp_commitment_sha256,
              timestamp_certificate_status,
              timestamp_generated_at,
              timestamp_policy_oid,
              timestamp_serial_number,
              timestamp_request,
              timestamp_request_sha256,
              timestamp_response,
              timestamp_response_sha256,
              timestamp_verified_at,
              created_by_subject,
              created_at
            )
            VALUES (
              $1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9,
              $10, $11, $12::jsonb, $13, $14, $15, $16, $17, $18, $19,
              $20, $21, $22
            )
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.caseId,
            snapshot.workId,
            JSON.stringify(snapshot.manifest),
            snapshot.integrity.manifestSha256,
            snapshot.integrity.algorithm,
            snapshot.integrity.keyId,
            snapshot.integrity.signature,
            snapshot.timestamp?.authority ?? null,
            snapshot.timestamp?.commitmentSha256 ?? null,
            snapshot.timestamp?.certificateStatus
              ? JSON.stringify(snapshot.timestamp.certificateStatus)
              : null,
            snapshot.timestamp?.generatedAt ?? null,
            snapshot.timestamp?.policyOid ?? null,
            snapshot.timestamp?.serialNumber ?? null,
            snapshot.timestamp
              ? Buffer.from(snapshot.timestamp.requestBase64, "base64")
              : null,
            snapshot.timestamp?.requestSha256 ?? null,
            snapshot.timestamp
              ? Buffer.from(snapshot.timestamp.responseBase64, "base64")
              : null,
            snapshot.timestamp?.responseSha256 ?? null,
            snapshot.timestamp?.verifiedAt ?? null,
            snapshot.createdBySubject,
            snapshot.createdAt,
          ],
        );
        await insertOutboxEvents(client, events);
      },
    );
  }
}

function mapEvidencePackage(
  row: EvidencePackageRow,
): EvidencePackageSnapshot {
  return {
    caseId: row.case_id,
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    id: row.id,
    integrity: {
      algorithm: row.signature_algorithm,
      keyId: row.signing_key_id,
      manifestSha256: row.manifest_sha256,
      signature: row.signature,
    },
    manifest: structuredClone(row.manifest),
    ...(row.timestamp_authority &&
    row.timestamp_commitment_sha256 &&
    row.timestamp_generated_at &&
    row.timestamp_policy_oid &&
    row.timestamp_serial_number &&
    row.timestamp_request &&
    row.timestamp_request_sha256 &&
    row.timestamp_response &&
    row.timestamp_response_sha256 &&
    row.timestamp_verified_at
      ? {
          timestamp: {
            authority: row.timestamp_authority,
            ...(row.timestamp_certificate_status
              ? {
                  certificateStatus: structuredClone(
                    row.timestamp_certificate_status,
                  ),
                }
              : {}),
            commitmentSha256: row.timestamp_commitment_sha256,
            generatedAt: toIsoString(row.timestamp_generated_at),
            hashAlgorithm: "sha256" as const,
            policyOid: row.timestamp_policy_oid,
            requestBase64: row.timestamp_request.toString("base64"),
            requestSha256: row.timestamp_request_sha256,
            responseBase64: row.timestamp_response.toString("base64"),
            responseSha256: row.timestamp_response_sha256,
            serialNumber: row.timestamp_serial_number,
            verifiedAt: toIsoString(row.timestamp_verified_at),
          },
        }
      : {}),
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };
}
