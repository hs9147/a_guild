import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  ObjectDeletionStore,
  WorkspaceDeletionObjectStoreKind,
} from "./workspace-deletion-repository.js";

export interface WorkspaceRetentionPolicy {
  activeLicenseRetentionDays: number;
  evidencePackageRetentionDays: number;
  licenseDocumentRetentionDays: number;
  version: string;
}

export interface ClaimDueWorkspaceRetentionExpirationsInput {
  claimedUntil: string;
  failedBefore: string;
  limit: number;
  now: string;
  policy: WorkspaceRetentionPolicy;
  workerId: string;
}

export interface ClaimedWorkspaceRetentionExpiration {
  claimOwner: string;
  requestId: string;
  retainedUntil: string;
  workId: string;
  workspaceId: string;
}

export interface WorkspaceRetentionExpirationObject {
  attempts: number;
  lastError?: string;
  objectKey: string;
  status: "deleted" | "failed" | "pending";
  storeKind: WorkspaceDeletionObjectStoreKind;
  updatedAt: string;
}

export interface WorkspaceRetentionExpirationRepository {
  claimDueRetentionExpirations(
    input: ClaimDueWorkspaceRetentionExpirationsInput,
  ): Promise<ClaimedWorkspaceRetentionExpiration[]>;
  completeRetentionExpiration(
    claim: ClaimedWorkspaceRetentionExpiration,
    completedAt: string,
    event: OutboxEvent,
  ): Promise<void>;
  failRetentionExpiration(
    claim: ClaimedWorkspaceRetentionExpiration,
    error: string,
    failedAt: string,
  ): Promise<void>;
  listRetentionExpirationObjects(
    claim: ClaimedWorkspaceRetentionExpiration,
  ): Promise<WorkspaceRetentionExpirationObject[]>;
  markRetentionExpirationObjectDeleted(
    claim: ClaimedWorkspaceRetentionExpiration,
    object: Pick<WorkspaceRetentionExpirationObject, "objectKey" | "storeKind">,
    deletedAt: string,
  ): Promise<void>;
  markRetentionExpirationObjectFailed(
    claim: ClaimedWorkspaceRetentionExpiration,
    object: Pick<WorkspaceRetentionExpirationObject, "objectKey" | "storeKind">,
    error: string,
    failedAt: string,
  ): Promise<void>;
}

export type WorkspaceRetentionExpirationStores = Partial<
  Record<WorkspaceDeletionObjectStoreKind, ObjectDeletionStore>
>;
