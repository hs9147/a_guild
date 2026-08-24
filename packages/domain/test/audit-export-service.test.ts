import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  AuditExportService,
  DomainValidationError,
  type AuditExportRecord,
  type OutboxEvent,
} from "../src/index.js";

describe("AuditExportService", () => {
  it("produces deterministic NDJSON and records its immutable digest", async () => {
    let saved: { event: OutboxEvent; record: AuditExportRecord } | undefined;
    let sequence = 0;
    const service = new AuditExportService(
      {
        async listEvents() {
          return [{
            aggregateId: "work-1",
            aggregateType: "work",
            id: "event-1",
            occurredAt: "2026-08-12T00:00:00.000Z",
            payload: { z: 1, a: { y: 2, x: 1 } },
            type: "work.created",
            version: 1,
            workspaceId: "workspace-1",
          }];
        },
        async saveExport(record, event) { saved = { event, record }; },
      },
      {
        async requirePermission(_workspaceId, _subject, permission) {
          expect(permission).toBe("manage_audit");
          return {} as never;
        },
      },
      {
        clock: { now: () => new Date("2026-08-13T00:00:00.000Z") },
        ids: { next: () => ["export-1", "event-2"][sequence++] ?? "unexpected-id" },
      },
    );

    const result = await service.generate({
      from: "2026-08-01T00:00:00.000Z",
      subject: "owner-1",
      to: "2026-08-12T23:59:59.999Z",
      workspaceId: "workspace-1",
    });
    const text = Buffer.from(result.bytes).toString("utf8");
    const lines = text.trimEnd().split("\n").map((line) => JSON.parse(line));

    expect(lines[0]).toMatchObject({
      eventCount: 1,
      exportId: "export-1",
      format: "artist-guild-audit-ndjson-v1",
      kind: "manifest",
    });
    expect(lines[1]).toMatchObject({
      id: "event-1",
      kind: "event",
      payload: { a: { x: 1, y: 2 }, z: 1 },
      payloadSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    expect(result.record.contentSha256).toBe(
      createHash("sha256").update(result.bytes).digest("hex"),
    );
    expect(result.record).not.toHaveProperty("requestedBySubjectHash");
    expect(saved?.record.requestedBySubjectHash).toBe(
      createHash("sha256").update("owner-1").digest("hex"),
    );
    expect(saved?.event).toMatchObject({
      aggregateType: "audit_export",
      type: "audit.export.created",
    });
  });

  it("requires callers to narrow exports that exceed the cap", async () => {
    const service = new AuditExportService(
      {
        async listEvents() {
          return Array.from({ length: 3 }, (_, index) => ({
            aggregateId: "work-1",
            aggregateType: "work",
            id: `event-${index}`,
            occurredAt: "2026-08-12T00:00:00.000Z",
            payload: {},
            type: "work.created",
            version: 1,
            workspaceId: "workspace-1",
          }));
        },
        async saveExport() { throw new Error("unexpected save"); },
      },
      { async requirePermission() { return {} as never; } },
      {
        clock: { now: () => new Date() },
        ids: { next: () => "export" },
      },
      { maximumEvents: 2 },
    );

    await expect(service.generate({
      from: "2026-08-01T00:00:00.000Z",
      subject: "owner",
      to: "2026-08-12T00:00:00.000Z",
      workspaceId: "workspace-1",
    })).rejects.toBeInstanceOf(DomainValidationError);
  });
});
