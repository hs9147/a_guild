import type {
  LicenseDocument,
  LicenseDocumentRepository,
  LicenseDocumentSnapshot,
  OutboxEvent,
} from "@artist-guild/domain";
import type {
  LicenseRecordSnapshot,
  WorkResponse,
} from "@artist-guild/contracts";
import type { Pool, QueryResultRow } from "pg";

import { insertOutboxEvents } from "./outbox-writer.js";
import { toIsoString } from "./rows.js";
import { withWorkspaceTransaction } from "./workspace-transaction.js";

interface LicenseDocumentRow extends QueryResultRow {
  created_at: Date | string;
  created_by_subject: string;
  document_sha256: string;
  id: string;
  license_id: string;
  license_revision_number: number;
  license_snapshot: LicenseRecordSnapshot;
  renderer_version: string;
  work_id: string;
  work_snapshot: WorkResponse;
  workspace_id: string;
}

const SELECT_COLUMNS = `
  id,
  workspace_id,
  license_id,
  work_id,
  license_revision_number,
  license_snapshot,
  work_snapshot,
  renderer_version,
  document_sha256,
  created_by_subject,
  created_at
`;

export class PostgresLicenseDocumentRepository
  implements LicenseDocumentRepository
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

  async findAllByLicense(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseDocumentSnapshot[]> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<LicenseDocumentRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM license_documents
            WHERE workspace_id = $1 AND license_id = $2
            ORDER BY license_revision_number DESC, created_at DESC, id DESC
          `,
          [workspaceId, licenseId],
        );
        return result.rows.map(mapLicenseDocument);
      },
    );
  }

  async findById(
    workspaceId: string,
    documentId: string,
  ): Promise<LicenseDocumentSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<LicenseDocumentRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM license_documents
            WHERE workspace_id = $1 AND id = $2
          `,
          [workspaceId, documentId],
        );
        return result.rows[0] ? mapLicenseDocument(result.rows[0]) : null;
      },
    );
  }

  async findByLicenseRevision(
    workspaceId: string,
    licenseId: string,
    revisionNumber: number,
  ): Promise<LicenseDocumentSnapshot | null> {
    return withWorkspaceTransaction(
      this.pool,
      workspaceId,
      async (client) => {
        const result = await client.query<LicenseDocumentRow>(
          `
            SELECT ${SELECT_COLUMNS}
            FROM license_documents
            WHERE workspace_id = $1
              AND license_id = $2
              AND license_revision_number = $3
          `,
          [workspaceId, licenseId, revisionNumber],
        );
        return result.rows[0] ? mapLicenseDocument(result.rows[0]) : null;
      },
    );
  }

  async save(
    document: LicenseDocument,
    events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = document.snapshot();
    await withWorkspaceTransaction(
      this.pool,
      snapshot.workspaceId,
      async (client) => {
        const inserted = await client.query(
          `
            INSERT INTO license_documents (
              id,
              workspace_id,
              license_id,
              work_id,
              license_revision_number,
              license_snapshot,
              work_snapshot,
              renderer_version,
              document_sha256,
              created_by_subject,
              created_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11
            )
            ON CONFLICT (workspace_id, license_id, license_revision_number)
            DO NOTHING
          `,
          [
            snapshot.id,
            snapshot.workspaceId,
            snapshot.licenseId,
            snapshot.workId,
            snapshot.licenseRevisionNumber,
            JSON.stringify(snapshot.licenseSnapshot),
            JSON.stringify(snapshot.workSnapshot),
            snapshot.rendererVersion,
            snapshot.documentSha256,
            snapshot.createdBySubject,
            snapshot.createdAt,
          ],
        );
        if ((inserted.rowCount ?? 0) > 0) {
          await insertOutboxEvents(client, events);
        }
      },
    );
  }
}

function mapLicenseDocument(
  row: LicenseDocumentRow,
): LicenseDocumentSnapshot {
  return {
    createdAt: toIsoString(row.created_at),
    createdBySubject: row.created_by_subject,
    documentSha256: row.document_sha256,
    id: row.id,
    licenseId: row.license_id,
    licenseRevisionNumber: row.license_revision_number,
    licenseSnapshot: structuredClone(row.license_snapshot),
    rendererVersion: row.renderer_version,
    workId: row.work_id,
    workSnapshot: structuredClone(row.work_snapshot),
    workspaceId: row.workspace_id,
  };
}
