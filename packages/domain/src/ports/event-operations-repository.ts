export interface EventOperationsMetrics {
  inbox: {
    completed: number;
    failed: number;
    maximumAttempts: number;
    oldestUnfinishedAt?: string;
    processing: number;
  };
  outbox: {
    failed: number;
    maximumAttempts: number;
    oldestPendingAt?: string;
    pending: number;
    publishedRetained: number;
  };
}

export interface EventRetentionResult {
  completedAt: string;
  inboxBefore: string;
  inboxDeleted: number;
  outboxBefore: string;
  outboxDeleted: number;
  runId: string;
}

export interface EventOperationsRepository {
  metrics(workspaceId: string): Promise<EventOperationsMetrics>;
  prune(input: {
    completedAt: string;
    inboxBefore: string;
    limit: number;
    outboxBefore: string;
    runId: string;
  }): Promise<EventRetentionResult>;
}
