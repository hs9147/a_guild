import type {
  MonitoringProviderBillingRecordResponse,
  MonitoringProviderCallStatus,
} from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
  MonitoringProviderBillingService,
  type FindMonitoringProviderCallsInput,
  type FinishMonitoringProviderCallInput,
  type MonitoringProviderBillingRepository,
  type MonitoringProviderCallRecord,
  type MonitoringProviderCallRepository,
  type SaveMonitoringProviderBillingRecordResult,
} from "../src/index.js";

describe("MonitoringProviderBillingService", () => {
  it("lists calls and records an immutable billed reconciliation", async () => {
    const calls = new MemoryCallRepository([providerCall()]);
    const billing = new MemoryBillingRepository();
    const service = new MonitoringProviderBillingService(
      calls,
      billing,
      dependencies(),
    );

    await expect(
      service.list({ workspaceId: " workspace-1 " }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: "call-1",
        status: "succeeded",
      }),
    ]);
    await expect(
      service.list({
        providerRequestId: " provider-request-1 ",
        workspaceId: "workspace-1",
      }),
    ).resolves.toHaveLength(1);
    await expect(
      service.list({
        providerRequestId: "missing-request",
        workspaceId: "workspace-1",
      }),
    ).resolves.toEqual([]);
    const reconciled = await service.reconcile(
      " workspace-1 ",
      " call-1 ",
      " owner-subject ",
      {
        amountMicros: "1",
        billableUnits: 1,
        currency: "krw",
        note: " 7월 청구서 ",
        providerReference: " invoice-line-1 ",
        status: "billed",
      },
    );

    expect(reconciled).toMatchObject({
      amountMicros: "1",
      billableUnits: 1,
      createdBySubject: "owner-subject",
      currency: "KRW",
      monitoringProviderCallId: "call-1",
      note: "7월 청구서",
      providerReference: "invoice-line-1",
      revisionNumber: 1,
      status: "billed",
      workspaceId: "workspace-1",
    });
    await expect(
      service.list({ workspaceId: "workspace-1" }),
    ).resolves.toEqual([
      expect.objectContaining({
        billing: expect.objectContaining({
          id: reconciled.id,
        }),
        id: "call-1",
      }),
    ]);
    await expect(
      service.reconcile(
        "workspace-1",
        "call-1",
        "another-owner",
        {
          amountMicros: "1",
          billableUnits: 1,
          currency: "KRW",
          note: "7월 청구서",
          providerReference: "invoice-line-1",
          status: "billed",
        },
      ),
    ).resolves.toEqual(reconciled);
    await expect(
      service.reconcile(
        "workspace-1",
        "call-1",
        "owner-subject",
        {
          amountMicros: "2",
          billableUnits: 1,
          currency: "KRW",
          status: "billed",
        },
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);

    const corrected = await service.correct(
      "workspace-1",
      "call-1",
      "billing-admin",
      " correction-request-1 ",
      {
        correctionReason: " 청구서에서 무료 허용량 확인 ",
        note: "공급자 포털 확인",
        providerReference: "invoice-line-1-correction",
        status: "not_billed",
      },
    );

    expect(corrected).toMatchObject({
      billableUnits: 0,
      correctionReason: "청구서에서 무료 허용량 확인",
      createdBySubject: "billing-admin",
      idempotencyKey: "correction-request-1",
      monitoringProviderCallId: "call-1",
      revisionNumber: 2,
      status: "not_billed",
      supersedesBillingRecordId: reconciled.id,
    });
    await expect(
      service.correct(
        "workspace-1",
        "call-1",
        "another-admin",
        "correction-request-1",
        {
          correctionReason: "청구서에서 무료 허용량 확인",
          note: "공급자 포털 확인",
          providerReference: "invoice-line-1-correction",
          status: "not_billed",
        },
      ),
    ).resolves.toEqual(corrected);
    await expect(
      service.correct(
        "workspace-1",
        "call-1",
        "billing-admin",
        "correction-request-1",
        {
          amountMicros: "2",
          billableUnits: 1,
          correctionReason: "다른 요청",
          currency: "KRW",
          status: "billed",
        },
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);
    await expect(
      service.history("workspace-1", "call-1"),
    ).resolves.toEqual([corrected, reconciled]);
    await expect(
      service.list({ workspaceId: "workspace-1" }),
    ).resolves.toEqual([
      expect.objectContaining({
        billing: expect.objectContaining({
          id: corrected.id,
          revisionNumber: 2,
        }),
      }),
    ]);
  });

  it("records not-billed calls and rejects invalid or unknown reconciliation", async () => {
    const service = new MonitoringProviderBillingService(
      new MemoryCallRepository([providerCall()]),
      new MemoryBillingRepository(),
      dependencies(),
    );

    await expect(
      service.reconcile(
        "workspace-1",
        "call-1",
        "owner-subject",
        {
          note: "무료 허용량",
          status: "not_billed",
        },
      ),
    ).resolves.toMatchObject({
      billableUnits: 0,
      note: "무료 허용량",
      status: "not_billed",
    });
    await expect(
      service.reconcile(
        "workspace-1",
        "missing",
        "owner-subject",
        {
          status: "not_billed",
        },
      ),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
    await expect(
      service.reconcile(
        "workspace-1",
        "call-2",
        "owner-subject",
        {
          amountMicros: "-1",
          billableUnits: 1,
          currency: "KRW",
          status: "billed",
        },
      ),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});

class MemoryCallRepository
  implements MonitoringProviderCallRepository
{
  constructor(
    private readonly calls: MonitoringProviderCallRecord[],
  ) {}

  async findAll(
    input: FindMonitoringProviderCallsInput,
  ): Promise<MonitoringProviderCallRecord[]> {
    return this.calls.filter(
      (call) =>
        call.workspaceId === input.workspaceId &&
        call.startedAt >= input.from &&
        call.startedAt <= input.to &&
        (!input.providerRequestId ||
          call.providerRequestId === input.providerRequestId),
    );
  }

  async findById(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderCallRecord | null> {
    return (
      this.calls.find(
        (call) =>
          call.workspaceId === workspaceId &&
          call.id === callId,
      ) ?? null
    );
  }

  async findByProviderRequestIds(
    workspaceId: string,
    provider: string,
    providerRequestIds: readonly string[],
  ): Promise<MonitoringProviderCallRecord[]> {
    const ids = new Set(providerRequestIds);
    return this.calls.filter(
      (call) =>
        call.workspaceId === workspaceId &&
        call.provider === provider &&
        Boolean(call.providerRequestId && ids.has(call.providerRequestId)),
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

class MemoryBillingRepository
  implements MonitoringProviderBillingRepository
{
  private readonly records: MonitoringProviderBillingRecordResponse[] = [];

  async appendCorrection(
    candidate: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    const existing = this.records.find(
      (record) =>
        record.workspaceId === candidate.workspaceId &&
        record.monitoringProviderCallId ===
          candidate.monitoringProviderCallId &&
        record.idempotencyKey === candidate.idempotencyKey,
    );

    if (existing) {
      return { created: false, record: structuredClone(existing) };
    }

    const current = (
      await this.findAllByCallId(
        candidate.workspaceId,
        candidate.monitoringProviderCallId,
      )
    )[0]!;
    const record = {
      ...structuredClone(candidate),
      revisionNumber: current.revisionNumber + 1,
      supersedesBillingRecordId: current.id,
    };
    this.records.push(record);
    return { created: true, record: structuredClone(record) };
  }

  async findAllByCallId(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    return this.records
      .filter(
        (record) =>
          record.workspaceId === workspaceId &&
          record.monitoringProviderCallId === callId,
      )
      .sort((left, right) => right.revisionNumber - left.revisionNumber)
      .map((record) => structuredClone(record));
  }

  async findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    const records = await Promise.all(
      callIds.map(async (callId) =>
        (await this.findAllByCallId(workspaceId, callId))[0],
      ),
    );

    return records.filter(
      (record): record is MonitoringProviderBillingRecordResponse =>
        record !== undefined,
    );
  }

  async save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    const existing = this.records.find(
      (candidate) =>
        candidate.workspaceId === record.workspaceId &&
        candidate.monitoringProviderCallId ===
          record.monitoringProviderCallId &&
        candidate.revisionNumber === 1,
    );

    if (existing) {
      return {
        created: false,
        record: structuredClone(existing),
      };
    }

    this.records.push(structuredClone(record));
    return {
      created: true,
      record: structuredClone(record),
    };
  }
}

function providerCall(
  status: MonitoringProviderCallStatus = "succeeded",
): MonitoringProviderCallRecord {
  return {
    finishedAt: "2026-07-29T00:00:01.000Z",
    id: "call-1",
    monitoringRunId: "run-1",
    provider: "provider-1",
    providerRequestId: "provider-request-1",
    requestedUnits: 1,
    startedAt: "2026-07-29T00:00:00.000Z",
    status,
    unitType: "image_web_detection",
    updatedAt: "2026-07-29T00:00:01.000Z",
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function dependencies() {
  let sequence = 0;

  return {
    clock: {
      now: () => new Date("2026-07-29T12:00:00.000Z"),
    },
    ids: {
      next: () => `billing-${++sequence}`,
    },
  };
}
