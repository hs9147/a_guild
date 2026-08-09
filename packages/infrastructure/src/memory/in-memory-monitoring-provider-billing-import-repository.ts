import type {
  MonitoringProviderBillingImportResponse,
  MonitoringProviderBillingImportRowResponse,
} from "@artist-guild/contracts";
import type {
  ListMonitoringProviderBillingImportsInput,
  MonitoringProviderBillingImportRepository,
  MonitoringProviderBillingImportSnapshot,
  SaveMonitoringProviderBillingImportResult,
} from "@artist-guild/domain";

export class InMemoryMonitoringProviderBillingImportRepository
  implements MonitoringProviderBillingImportRepository
{
  private readonly imports = new Map<
    string,
    MonitoringProviderBillingImportResponse
  >();
  private readonly rows = new Map<
    string,
    MonitoringProviderBillingImportRowResponse[]
  >();

  async findAll(
    input: ListMonitoringProviderBillingImportsInput,
  ): Promise<MonitoringProviderBillingImportResponse[]> {
    return [...this.imports.values()]
      .filter(
        (record) =>
          record.workspaceId === input.workspaceId &&
          (!input.provider || record.provider === input.provider),
      )
      .sort(
        (left, right) =>
          right.importedAt.localeCompare(left.importedAt) ||
          right.id.localeCompare(left.id),
      )
      .slice(0, input.limit)
      .map((record) => structuredClone(record));
  }

  async findById(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportResponse | null> {
    const record = this.imports.get(importId);
    return record?.workspaceId === workspaceId
      ? structuredClone(record)
      : null;
  }

  async findRows(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportRowResponse[]> {
    const record = this.imports.get(importId);
    if (record?.workspaceId !== workspaceId) return [];
    return structuredClone(this.rows.get(importId) ?? []);
  }

  async save(
    snapshot: MonitoringProviderBillingImportSnapshot,
  ): Promise<SaveMonitoringProviderBillingImportResult> {
    const existing = [...this.imports.values()].find(
      (record) =>
        record.workspaceId === snapshot.record.workspaceId &&
        record.provider === snapshot.record.provider &&
        record.sourceSha256 === snapshot.record.sourceSha256,
    );
    if (existing) {
      return {
        created: false,
        record: structuredClone(existing),
        rows: structuredClone(this.rows.get(existing.id) ?? []),
      };
    }
    this.imports.set(
      snapshot.record.id,
      structuredClone(snapshot.record),
    );
    this.rows.set(snapshot.record.id, structuredClone(snapshot.rows));
    return { created: true, ...structuredClone(snapshot) };
  }
}
