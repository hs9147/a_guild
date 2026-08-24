import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { WorkspaceDataExportService, type WorkspaceDataExportRecord, type OutboxEvent } from "../src/index.js";

describe("WorkspaceDataExportService", () => {
  it("creates canonical integrity-addressed NDJSON and records only the subject hash", async () => {
    let saved: { record: WorkspaceDataExportRecord; event: OutboxEvent } | undefined;
    let sequence = 0;
    const service = new WorkspaceDataExportService({
      async listItems(_workspaceId, limit) {
        expect(limit).toBe(100_001);
        return [
          { section: "works", data: { z: 2, id: "work-1", nested: { y: 2, a: 1 } } },
          { section: "vault_files", data: { id: "file-1", sha256: "a".repeat(64) } },
        ];
      },
      async saveExport(record, event) { saved = { record, event }; },
    }, { async requirePermission(_workspaceId, _subject, permission) { expect(permission).toBe("manage_audit"); return {} as never; } }, {
      clock: { now: () => new Date("2026-08-13T00:00:00.000Z") },
      ids: { next: () => ["export-1", "event-1"][sequence++] ?? "unexpected" },
    });
    const result = await service.generate({ subject: "owner-1", workspaceId: "workspace-1" });
    const lines = Buffer.from(result.bytes).toString("utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
    expect(lines[0]).toMatchObject({ format: "artist-guild-workspace-data-ndjson-v1", recordCount: 2, sectionCounts: { vault_files: 1, works: 1 } });
    expect(lines[1]).toEqual({ data: { id: "work-1", nested: { a: 1, y: 2 }, z: 2 }, kind: "record", section: "works" });
    expect(result.contentSha256).toBe(createHash("sha256").update(result.bytes).digest("hex"));
    expect(saved?.record.requestedBySubjectHash).toBe(createHash("sha256").update("owner-1").digest("hex"));
    expect(saved?.event).toMatchObject({ aggregateType: "workspace_data_export", type: "workspace.data.export.created" });
  });
});
