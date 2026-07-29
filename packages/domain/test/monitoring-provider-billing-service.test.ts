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
        call.startedAt <= input.to,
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
  private record: MonitoringProviderBillingRecordResponse | undefined;

  async findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    return this.record?.workspaceId === workspaceId &&
      callIds.includes(this.record.monitoringProviderCallId)
      ? [structuredClone(this.record)]
      : [];
  }

  async save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    if (this.record) {
      return {
        created: false,
        record: structuredClone(this.record),
      };
    }

    this.record = structuredClone(record);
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
