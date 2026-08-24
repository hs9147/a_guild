import type { OutboxEvent } from "../events/outbox-event.js";

export interface BackupRecoveryPointVerification {
  blockingRecoveryPointCount: number;
  blockingRecoveryPointReferenceHashes: string[];
  checkedAt: string;
  latestBlockingRecoveryPointCreatedAt?: string;
  providerId: string;
  scopeReferenceHashes: string[];
}

export interface BackupRecoveryPointVerifier {
  readonly providerId: string;
  verify(boundaryAt: string): Promise<BackupRecoveryPointVerification>;
}

export interface ClaimDueWorkspaceDeletionBackupProofsInput {
  claimedUntil: string;
  limit: number;
  now: string;
  retryBefore: string;
  workerId: string;
}

export interface ClaimedWorkspaceDeletionBackupProof {
  boundaryAt: string;
  claimOwner: string;
  requestId: string;
  workspaceId: string;
}

export interface RecordWorkspaceDeletionBackupCheckInput {
  blockingRecoveryPointCount: number;
  checkedAt: string;
  claimOwner: string;
  evidence?: Record<string, unknown>;
  evidenceSha256?: string;
  lastError?: string;
  latestBlockingRecoveryPointCreatedAt?: string;
  providerId: string;
  requestId: string;
  status: "failed" | "pending" | "verified";
  workspaceId: string;
}

export interface WorkspaceDeletionBackupProofRepository {
  claimDueBackupProofs(
    input: ClaimDueWorkspaceDeletionBackupProofsInput,
  ): Promise<ClaimedWorkspaceDeletionBackupProof[]>;
  recordBackupCheck(
    input: RecordWorkspaceDeletionBackupCheckInput,
    event?: OutboxEvent,
  ): Promise<void>;
}
