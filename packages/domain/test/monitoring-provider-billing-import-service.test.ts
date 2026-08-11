import type {
  MonitoringProviderBillingImportResponse,
  MonitoringProviderBillingImportRowResponse,
  MonitoringProviderBillingRecordResponse,
} from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
  MonitoringProviderBillingImportService,
  type FindMonitoringProviderCallsInput,
  type FinishMonitoringProviderCallInput,
  type ListMonitoringProviderBillingImportsInput,
  type MonitoringProviderBillingImportRepository,
  type MonitoringProviderBillingImportSnapshot,
  type MonitoringProviderBillingRepository,
  type MonitoringProviderCallRecord,
  type MonitoringProviderCallRepository,
  type SaveMonitoringProviderBillingImportResult,
  type SaveMonitoringProviderBillingRecordResult,
} from "../src/index.js";

describe("MonitoringProviderBillingImportService", () => {
  it("preserves an export and recommends only exact one-to-one request ID matches", async () => {
    const imports = new MemoryImportRepository();
    const service = new MonitoringProviderBillingImportService(
      new MemoryCallRepository([
        call("call-exact", "request-exact"),
        call("call-ambiguous-1", "request-ambiguous"),
        call("call-ambiguous-2", "request-ambiguous"),
        call("call-duplicate", "request-duplicate"),
      ]),
      new MemoryBillingRepository([
        billingRecord("billing-exact", "call-exact"),
      ]),
      imports,
      dependencies(),
    );
    const input = exportInput();
    const saved = await service.importExport(
      " workspace-1 ",
      " billing-admin ",
      input,
    );

    expect(saved.created).toBe(true);
    expect(saved.record).toMatchObject({
      ambiguousRowCount: 3,
      importedBySubject: "billing-admin",
      matchedRowCount: 1,
      provider: "provider-1",
      rowCount: 6,
      unmatchedRowCount: 2,
      workspaceId: "workspace-1",
    });
    expect(saved.record.normalizedSha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(saved.rows).toEqual([
      expect.objectContaining({
        existingBillingRecordId: "billing-exact",
        matchReason: "exact_request_id",
        matchStatus: "matched",
        matchedCallId: "call-exact",
        recommendedReconciliation: {
          amountMicros: "1000000",
          billableUnits: 1,
          currency: "KRW",
          providerReference: "invoice-line-exact",
          status: "billed",
        },
        rowNumber: 1,
      }),
      expect.objectContaining({
        candidateCallCount: 1,
        matchReason: "duplicate_export_request_id",
        matchStatus: "ambiguous",
        rowNumber: 2,
      }),
      expect.objectContaining({
        matchReason: "duplicate_export_request_id",
        matchStatus: "ambiguous",
        rowNumber: 3,
      }),
      expect.objectContaining({
        candidateCallCount: 2,
        matchReason: "multiple_matching_calls",
        matchStatus: "ambiguous",
        rowNumber: 4,
      }),
      expect.objectContaining({
        matchReason: "missing_request_id",
        matchStatus: "unmatched",
        rowNumber: 5,
      }),
      expect.objectContaining({
        matchReason: "no_matching_call",
        matchStatus: "unmatched",
        rowNumber: 6,
      }),
    ]);
    expect(saved.rows.slice(1)).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({ recommendedReconciliation: expect.anything() }),
      ]),
    );

    const repeated = await service.importExport(
      "workspace-1",
      "another-admin",
      {
        ...input,
        sourceReference: "renamed-export.csv",
      },
    );
    expect(repeated.created).toBe(false);
    expect(repeated.record.id).toBe(saved.record.id);
    expect(repeated.record.sourceReference).toBe("invoice-2026-08.csv");
    await expect(
      service.list({ provider: " provider-1 ", workspaceId: "workspace-1" }),
    ).resolves.toEqual([saved.record]);
    await expect(
      service.rows("workspace-1", saved.record.id),
    ).resolves.toEqual(saved.rows);
  });

  it("rejects hash reuse with changed normalized rows and invalid inputs", async () => {
    const service = new MonitoringProviderBillingImportService(
      new MemoryCallRepository([]),
      new MemoryBillingRepository([]),
      new MemoryImportRepository(),
      dependencies(),
    );
    const input = exportInput();
    await service.importExport("workspace-1", "admin", input);

    await expect(
      service.importExport("workspace-1", "admin", {
        ...input,
        rows: [
          {
            ...input.rows[0]!,
            amountMicros: "2",
          },
        ],
      }),
    ).rejects.toBeInstanceOf(DomainConflictError);
    await expect(
      service.importExport("workspace-1", "admin", {
        ...input,
        sourceSha256: "bad",
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    await expect(
      service.rows("workspace-1", "missing-import"),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
    await expect(
      service.list({ provider: " ", workspaceId: "workspace-1" }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});

class MemoryCallRepository implements MonitoringProviderCallRepository {
  constructor(private readonly calls: MonitoringProviderCallRecord[]) {}

  async findAll(
    _input: FindMonitoringProviderCallsInput,
  ): Promise<MonitoringProviderCallRecord[]> {
    return [];
  }

  async findById(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderCallRecord | null> {
    return this.calls.find(
      (candidate) =>
        candidate.workspaceId === workspaceId && candidate.id === callId,
    ) ?? null;
  }

  async findByProviderRequestIds(
    workspaceId: string,
    provider: string,
    providerRequestIds: readonly string[],
  ): Promise<MonitoringProviderCallRecord[]> {
    const ids = new Set(providerRequestIds);
    return this.calls.filter(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.provider === provider &&
        Boolean(
          candidate.providerRequestId && ids.has(candidate.providerRequestId),
        ),
    );
  }

  async finish(
    _workspaceId: string,
    _callId: string,
    _input: FinishMonitoringProviderCallInput,
  ): Promise<MonitoringProviderCallRecord> {
    throw new Error("not implemented");
  }

  async start(_call: MonitoringProviderCallRecord): Promise<void> {
    throw new Error("not implemented");
  }
}

class MemoryBillingRepository implements MonitoringProviderBillingRepository {
  constructor(
    private readonly records: MonitoringProviderBillingRecordResponse[],
  ) {}

  async appendCorrection(
    _candidate: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    throw new Error("not implemented");
  }

  async findAllByCallId(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    return this.records.filter(
      (record) =>
        record.workspaceId === workspaceId &&
        record.monitoringProviderCallId === callId,
    );
  }

  async findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    const ids = new Set(callIds);
    return this.records.filter(
      (record) =>
        record.workspaceId === workspaceId &&
        ids.has(record.monitoringProviderCallId),
    );
  }

  async save(
    _record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    throw new Error("not implemented");
  }
}

class MemoryImportRepository
  implements MonitoringProviderBillingImportRepository
{
  private snapshots: MonitoringProviderBillingImportSnapshot[] = [];

  async findAll(
    input: ListMonitoringProviderBillingImportsInput,
  ): Promise<MonitoringProviderBillingImportResponse[]> {
    return this.snapshots
      .map((snapshot) => snapshot.record)
      .filter(
        (record) =>
          record.workspaceId === input.workspaceId &&
          (!input.provider || record.provider === input.provider),
      )
      .slice(0, input.limit)
      .map((record) => structuredClone(record));
  }

  async findById(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportResponse | null> {
    return structuredClone(
      this.snapshots.find(
        (snapshot) =>
          snapshot.record.workspaceId === workspaceId &&
          snapshot.record.id === importId,
      )?.record ?? null,
    );
  }

  async findRows(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportRowResponse[]> {
    return structuredClone(
      this.snapshots.find(
        (snapshot) =>
          snapshot.record.workspaceId === workspaceId &&
          snapshot.record.id === importId,
      )?.rows ?? [],
    );
  }

  async save(
    snapshot: MonitoringProviderBillingImportSnapshot,
  ): Promise<SaveMonitoringProviderBillingImportResult> {
    const existing = this.snapshots.find(
      (candidate) =>
        candidate.record.workspaceId === snapshot.record.workspaceId &&
        candidate.record.provider === snapshot.record.provider &&
        candidate.record.sourceSha256 === snapshot.record.sourceSha256,
    );
    if (existing) {
      return { created: false, ...structuredClone(existing) };
    }
    this.snapshots.push(structuredClone(snapshot));
    return { created: true, ...structuredClone(snapshot) };
  }
}

function call(id: string, providerRequestId: string): MonitoringProviderCallRecord {
  return {
    finishedAt: "2026-08-01T00:00:01.000Z",
    id,
    monitoringRunId: `run-${id}`,
    provider: "provider-1",
    providerRequestId,
    requestedUnits: 1,
    startedAt: "2026-08-01T00:00:00.000Z",
    status: "succeeded",
    unitType: "image_web_detection",
    updatedAt: "2026-08-01T00:00:01.000Z",
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function billingRecord(
  id: string,
  callId: string,
): MonitoringProviderBillingRecordResponse {
  return {
    amountMicros: "1000000",
    billableUnits: 1,
    createdAt: "2026-08-02T00:00:00.000Z",
    createdBySubject: "owner",
    currency: "KRW",
    id,
    monitoringProviderCallId: callId,
    reconciledAt: "2026-08-02T00:00:00.000Z",
    revisionNumber: 1,
    status: "billed",
    workspaceId: "workspace-1",
  };
}

function exportInput() {
  return {
    periodEndedAt: "2026-08-01T23:59:59.000Z",
    periodStartedAt: "2026-08-01T00:00:00.000Z",
    provider: " provider-1 ",
    rows: [
      row("invoice-line-exact", "request-exact", "1000000"),
      row("invoice-line-duplicate-1", "request-duplicate", "2000000"),
      row("invoice-line-duplicate-2", "request-duplicate", "3000000"),
      row("invoice-line-ambiguous", "request-ambiguous", "4000000"),
      row("invoice-line-missing", undefined, "5000000"),
      row("invoice-line-unmatched", "request-missing", "6000000"),
    ],
    sourceReference: " invoice-2026-08.csv ",
    sourceSha256: "a".repeat(64),
  };
}

function row(
  providerReference: string,
  providerRequestId: string | undefined,
  amountMicros: string,
) {
  return {
    amountMicros,
    billableUnits: 1,
    currency: "krw",
    providerReference,
    ...(providerRequestId ? { providerRequestId } : {}),
    usageEndedAt: "2026-08-01T00:00:01.000Z",
    usageStartedAt: "2026-08-01T00:00:00.000Z",
  };
}

function dependencies() {
  let sequence = 0;
  return {
    clock: { now: () => new Date("2026-08-03T00:00:00.000Z") },
    ids: { next: () => `billing-import-${++sequence}` },
  };
}
