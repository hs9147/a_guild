import type {
  EvidencePackage,
  EvidencePackageRepository,
  EvidencePackageSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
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
              created_by_subject,
              created_at
            )
            VALUES (
              $1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11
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
    workId: row.work_id,
    workspaceId: row.workspace_id,
  };
}
