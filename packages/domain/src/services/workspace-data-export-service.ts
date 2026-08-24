import { createHash } from "node:crypto";

import { DomainValidationError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import type { WorkDependencies } from "../model/work.js";
import type { WorkspaceDataExportRepository } from "../ports/workspace-data-export-repository.js";
import type { WorkspaceService } from "./workspace-service.js";

export class WorkspaceDataExportService {
  constructor(
    private readonly repository: WorkspaceDataExportRepository,
    private readonly workspaces: Pick<WorkspaceService, "requirePermission">,
    private readonly dependencies: WorkDependencies,
    private readonly maximumRecords = 100_000,
  ) {}

  async generate(input: { subject: string; workspaceId: string }) {
    await this.workspaces.requirePermission(input.workspaceId, input.subject, "manage_audit");
    const items = await this.repository.listItems(input.workspaceId, this.maximumRecords + 1);
    if (items.length > this.maximumRecords) {
      throw new DomainValidationError(`내보내기 레코드가 ${this.maximumRecords}개를 초과했습니다.`);
    }
    const createdAt = this.dependencies.clock.now().toISOString();
    const id = this.dependencies.ids.next();
    const sectionCounts: Record<string, number> = {};
    for (const item of items) sectionCounts[item.section] = (sectionCounts[item.section] ?? 0) + 1;
    const lines = [
      canonical({ createdAt, exportId: id, format: "artist-guild-workspace-data-ndjson-v1", kind: "manifest", recordCount: items.length, sectionCounts, workspaceId: input.workspaceId }),
      ...items.map((item) => canonical({ data: item.data, kind: "record", section: item.section })),
    ];
    const bytes = Buffer.from(`${lines.join("\n")}\n`, "utf8");
    const contentSha256 = sha256(bytes);
    const record = { contentSha256, createdAt, id, recordCount: items.length, requestedBySubjectHash: sha256(input.subject.trim()), sectionCounts, workspaceId: input.workspaceId };
    await this.repository.saveExport(record, createOutboxEvent({
      aggregateId: id,
      aggregateType: "workspace_data_export",
      payload: { contentSha256, recordCount: items.length, sectionCounts },
      type: "workspace.data.export.created",
      workspaceId: input.workspaceId,
    }, this.dependencies));
    return { bytes, contentSha256, contentType: "application/x-ndjson; charset=utf-8" as const, fileName: `workspace-data-${encodeURIComponent(input.workspaceId).replace(/%/gu, "_").slice(0, 100)}-${createdAt.slice(0, 10)}.ndjson`, id, recordCount: items.length, sectionCounts };
  }
}

function canonical(value: unknown): string { return JSON.stringify(sort(value)); }
function sort(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sort);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, sort(item)]));
}
function sha256(value: string | Uint8Array): string { return createHash("sha256").update(value).digest("hex"); }
