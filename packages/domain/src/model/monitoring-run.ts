export type MonitoringRunTrigger =
  | "manual"
  | "scheduled"
  | "vault_file_available"
  | "work_activated";

export type MonitoringRunStatus =
  | "completed"
  | "failed"
  | "running"
  | "skipped";

export type MonitoringRunSkipReason =
  | "derivative_unavailable"
  | "derivative_unsupported"
  | "work_not_active";

export interface MonitoringRunRecord {
  attemptCount: number;
  derivativeFileId?: string;
  errorCode?: string;
  finishedAt?: string;
  id: string;
  idempotencyKey: string;
  matchesReceived?: number;
  provider: string;
  recorded?: number;
  skipReason?: MonitoringRunSkipReason;
  startedAt: string;
  status: MonitoringRunStatus;
  trigger: MonitoringRunTrigger;
  updatedAt: string;
  workId: string;
  workspaceId: string;
}
