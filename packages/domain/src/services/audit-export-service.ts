import { createHash } from "node:crypto";

import { DomainValidationError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  AuditExportRecord,
  AuditExportRepository,
} from "../ports/audit-export-repository.js";
import type { WorkspaceService } from "./workspace-service.js";

export interface AuditExportServiceOptions {
  maximumEvents?: number;
}

export interface GeneratedAuditExport {
  bytes: Uint8Array;
  contentType: "application/x-ndjson; charset=utf-8";
  fileName: string;
  record: Omit<AuditExportRecord, "requestedBySubjectHash">;
}

export class AuditExportService {
  private readonly maximumEvents: number;

  constructor(
    private readonly repository: AuditExportRepository,
    private readonly workspaces: Pick<WorkspaceService, "requirePermission">,
    private readonly dependencies: WorkDependencies,
    options: AuditExportServiceOptions = {},
  ) {
    this.maximumEvents = options.maximumEvents ?? 10_000;
    if (!Number.isSafeInteger(this.maximumEvents) || this.maximumEvents < 1 ||
        this.maximumEvents > 100_000) {
      throw new Error("감사 export 최대 이벤트 수가 올바르지 않습니다.");
    }
  }

  async generate(input: {
    from: string;
    subject: string;
    to: string;
    workspaceId: string;
  }): Promise<GeneratedAuditExport> {
    await this.workspaces.requirePermission(
      input.workspaceId,
      input.subject,
      "manage_audit",
    );
    const from = timestamp(input.from, "감사 시작 시각");
    const to = timestamp(input.to, "감사 종료 시각");
    if (from > to) throw new DomainValidationError("감사 조회 기간이 올바르지 않습니다.");
    const events = await this.repository.listEvents({
      from,
      limit: this.maximumEvents + 1,
      to,
      workspaceId: input.workspaceId,
    });
    if (events.length > this.maximumEvents) {
      throw new DomainValidationError(
        `감사 이벤트가 ${this.maximumEvents}개를 초과했습니다. 기간을 나누어 내보내세요.`,
      );
    }
    const createdAt = this.dependencies.clock.now().toISOString();
    const id = this.dependencies.ids.next();
    const manifest = {
      createdAt,
      eventCount: events.length,
      exportId: id,
      format: "artist-guild-audit-ndjson-v1",
      from,
      to,
      workspaceId: input.workspaceId,
    };
    const lines = [
      canonicalJson({ kind: "manifest", ...manifest }),
      ...events.map((event) => canonicalJson({
        aggregateId: event.aggregateId,
        aggregateType: event.aggregateType,
        id: event.id,
        kind: "event",
        occurredAt: event.occurredAt,
        payload: event.payload,
        payloadSha256: sha256(canonicalJson(event.payload)),
        type: event.type,
        version: event.version,
        workspaceId: event.workspaceId,
      })),
    ];
    const bytes = Buffer.from(`${lines.join("\n")}\n`, "utf8");
    const contentSha256 = sha256(bytes);
    const record: AuditExportRecord = {
      contentSha256,
      createdAt,
      eventCount: events.length,
      format: "ndjson",
      from,
      id,
      requestedBySubjectHash: sha256(input.subject.trim()),
      to,
      workspaceId: input.workspaceId,
    };
    await this.repository.saveExport(
      record,
      createOutboxEvent(
        {
          aggregateId: id,
          aggregateType: "audit_export",
          payload: {
            contentSha256,
            eventCount: events.length,
            format: record.format,
            from,
            to,
          },
          type: "audit.export.created",
          workspaceId: input.workspaceId,
        },
        this.dependencies,
      ),
    );
    const { requestedBySubjectHash: _subjectHash, ...publicRecord } = record;
    return {
      bytes,
      contentType: "application/x-ndjson; charset=utf-8",
      fileName: `audit-${safeFilePart(input.workspaceId)}-${createdAt.slice(0, 10)}.ndjson`,
      record: publicRecord,
    };
  }
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, sortValue(item)]),
  );
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function timestamp(value: string, label: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  return parsed.toISOString();
}

function safeFilePart(value: string): string {
  const encoded = encodeURIComponent(value).replace(/%/gu, "_");
  return encoded.slice(0, 100) || "workspace";
}
