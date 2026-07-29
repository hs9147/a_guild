import { describe, expect, it, vi } from "vitest";

import {
  DomainConflictError,
  DomainNotFoundError,
  MonitoringExecutionService,
  type MonitoringRunRecord,
} from "../src/index.js";

describe("MonitoringExecutionService", () => {
  it("claims, executes, and completes a monitoring run", async () => {
    const claim = vi.fn(async (input) => ({
      acquired: true as const,
      run: runningRun(input),
    }));
    const complete = vi.fn(async (
      _workspaceId: string,
      _runId: string,
      input,
    ) => ({
      ...runningRun({
        id: "run-1",
        idempotencyKey: "event-1",
        provider: "provider-1",
        startedAt: "2026-07-29T00:00:00.000Z",
        trigger: "vault_file_available",
        workId: "work-1",
        workspaceId: "workspace-1",
      }),
      derivativeFileId: input.derivativeFileId,
      finishedAt: input.finishedAt,
      matchesReceived: input.matchesReceived,
      recorded: input.recorded,
      status: "completed" as const,
      updatedAt: input.updatedAt,
    }));
    const monitor = vi.fn(async () => ({
      derivativeFileId: "file-1",
      matchesReceived: 4,
      provider: "provider-1",
      recorded: 3,
      status: "completed" as const,
    }));
    const service = new MonitoringExecutionService(
      {
        monitor,
        providerId: "provider-1",
      },
      {
        claim,
        complete,
        fail: vi.fn(),
        findById: vi.fn(),
        findDue: vi.fn(),
      },
      dependencies(),
    );

    const result = await service.execute({
      idempotencyKey: "event-1",
      trigger: "vault_file_available",
      workId: "work-1",
      workspaceId: "workspace-1",
    });

    expect(result).toMatchObject({
      executionStatus: "executed",
      monitoring: {
        recorded: 3,
        status: "completed",
      },
      run: {
        id: "run-1",
        status: "completed",
      },
    });
    expect(claim).toHaveBeenCalledWith({
      id: "run-1",
      idempotencyKey: "event-1",
      provider: "provider-1",
      reclaimBefore: "2026-07-28T23:55:00.000Z",
      startedAt: "2026-07-29T00:00:00.000Z",
      trigger: "vault_file_available",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    expect(complete).toHaveBeenCalledWith(
      "workspace-1",
      "run-1",
      {
        derivativeFileId: "file-1",
        finishedAt: "2026-07-29T00:00:01.000Z",
        matchesReceived: 4,
        recorded: 3,
        status: "completed",
        updatedAt: "2026-07-29T00:00:01.000Z",
      },
    );
  });

  it("deduplicates finished runs and rejects concurrent execution", async () => {
    const monitor = vi.fn();
    const finished = {
      ...baseRun(),
      derivativeFileId: "file-1",
      finishedAt: "2026-07-29T00:00:01.000Z",
      matchesReceived: 1,
      recorded: 1,
      status: "completed" as const,
    };
    const duplicate = new MonitoringExecutionService(
      {
        monitor,
        providerId: "provider-1",
      },
      repositoryWithClaim({
        acquired: false,
        reason: "already_finished",
        run: finished,
      }),
      dependencies(),
    );

    await expect(
      duplicate.execute(command()),
    ).resolves.toEqual({
      executionStatus: "duplicate",
      run: finished,
    });

    const inProgress = new MonitoringExecutionService(
      {
        monitor,
        providerId: "provider-1",
      },
      repositoryWithClaim({
        acquired: false,
        reason: "in_progress",
        run: baseRun(),
      }),
      dependencies(),
    );

    await expect(
      inProgress.execute(command()),
    ).rejects.toBeInstanceOf(DomainConflictError);
    expect(monitor).not.toHaveBeenCalled();
  });

  it("records a bounded failure code and rethrows provider errors", async () => {
    const failure = new DomainNotFoundError("missing");
    const fail = vi.fn(async () => ({
      ...baseRun(),
      errorCode: "target_not_found",
      finishedAt: "2026-07-29T00:00:01.000Z",
      status: "failed" as const,
    }));
    const service = new MonitoringExecutionService(
      {
        monitor: vi.fn(async () => {
          throw failure;
        }),
        providerId: "provider-1",
      },
      {
        claim: vi.fn(async () => ({
          acquired: true as const,
          run: baseRun(),
        })),
        complete: vi.fn(),
        fail,
        findById: vi.fn(),
        findDue: vi.fn(),
      },
      dependencies(),
    );

    await expect(service.execute(command())).rejects.toBe(failure);
    expect(fail).toHaveBeenCalledWith(
      "workspace-1",
      "run-1",
      {
        errorCode: "target_not_found",
        finishedAt: "2026-07-29T00:00:01.000Z",
        updatedAt: "2026-07-29T00:00:01.000Z",
      },
    );
  });
});

function command() {
  return {
    idempotencyKey: "event-1",
    trigger: "vault_file_available" as const,
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function dependencies() {
  const timestamps = [
    new Date("2026-07-29T00:00:00.000Z"),
    new Date("2026-07-29T00:00:01.000Z"),
  ];

  return {
    clock: {
      now: () => timestamps.shift() ?? timestamps[0]!,
    },
    ids: {
      next: () => "run-1",
    },
  };
}

function repositoryWithClaim(result: {
  acquired: false;
  reason: "already_finished" | "in_progress";
  run: MonitoringRunRecord;
}) {
  return {
    claim: vi.fn(async () => result),
    complete: vi.fn(),
    fail: vi.fn(),
    findById: vi.fn(),
    findDue: vi.fn(),
  };
}

function baseRun(): MonitoringRunRecord {
  return {
    attemptCount: 1,
    id: "run-1",
    idempotencyKey: "event-1",
    provider: "provider-1",
    startedAt: "2026-07-29T00:00:00.000Z",
    status: "running",
    trigger: "vault_file_available",
    updatedAt: "2026-07-29T00:00:00.000Z",
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function runningRun(
  input: Partial<MonitoringRunRecord> & {
    id: string;
    idempotencyKey: string;
    provider: string;
    startedAt: string;
    trigger: MonitoringRunRecord["trigger"];
    workId: string;
    workspaceId: string;
  },
): MonitoringRunRecord {
  return {
    attemptCount: 1,
    status: "running",
    updatedAt: input.startedAt,
    ...input,
  };
}
