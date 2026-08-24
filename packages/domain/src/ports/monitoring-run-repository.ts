import type { MonitoringProviderCallSummary } from "@artist-guild/contracts";

import type {
  MonitoringRunRecord,
  MonitoringRunSkipReason,
  MonitoringRunStatus,
  MonitoringRunTrigger,
} from "../model/monitoring-run.js";

export interface ClaimMonitoringRunInput {
  id: string;
  idempotencyKey: string;
  provider: string;
  reclaimBefore: string;
  startedAt: string;
  trigger: MonitoringRunTrigger;
  workId: string;
  workspaceId: string;
}

export type ClaimMonitoringRunResult =
  | {
      acquired: true;
      run: MonitoringRunRecord;
    }
  | {
      acquired: false;
      reason: "already_finished" | "in_progress";
      run: MonitoringRunRecord;
    };

export type CompleteMonitoringRunInput =
  | {
      derivativeFileId: string;
      finishedAt: string;
      matchesReceived: number;
      recorded: number;
      status: "completed";
      updatedAt: string;
    }
  | {
      finishedAt: string;
      reason: MonitoringRunSkipReason;
      status: "skipped";
      updatedAt: string;
    };

export interface FailMonitoringRunInput {
  errorCode: string;
  finishedAt: string;
  updatedAt: string;
}

export interface MonitoringScheduleCandidate {
  monitoringIntervalMinutes?: number;
  workId: string;
  workspaceId: string;
}

export interface FindDueMonitoringRunsInput {
  dueBefore: string;
  limit: number;
  now?: string;
  provider: string;
  reclaimBefore: string;
  retryBefore: string;
}

export interface MonitoringRunRepository {
  claim(
    input: ClaimMonitoringRunInput,
  ): Promise<ClaimMonitoringRunResult>;
  complete(
    workspaceId: string,
    runId: string,
    input: CompleteMonitoringRunInput,
  ): Promise<MonitoringRunRecord>;
  fail(
    workspaceId: string,
    runId: string,
    input: FailMonitoringRunInput,
  ): Promise<MonitoringRunRecord>;
  findDue(
    input: FindDueMonitoringRunsInput,
  ): Promise<MonitoringScheduleCandidate[]>;
  findById(
    workspaceId: string,
    runId: string,
  ): Promise<MonitoringRunRecord | null>;
}

export interface FindMonitoringRunsInput {
  from: string;
  limit: number;
  provider?: string;
  status?: MonitoringRunStatus;
  to: string;
  workId?: string;
  workspaceId: string;
}

export interface SummarizeMonitoringRunsInput {
  from: string;
  provider?: string;
  to: string;
  workId?: string;
  workspaceId: string;
}

export interface MonitoringRunSummaryMetrics {
  averageDurationMs: number | null;
  matchesReceived: number;
  providerCalls: MonitoringProviderCallSummary;
  recorded: number;
  statusCounts: Record<MonitoringRunStatus, number>;
  total: number;
}

export interface MonitoringRunQueryRepository {
  findAll(
    input: FindMonitoringRunsInput,
  ): Promise<MonitoringRunRecord[]>;
  summarize(
    input: SummarizeMonitoringRunsInput,
  ): Promise<MonitoringRunSummaryMetrics>;
}
