import type {
  WorkspaceDeletionInventorySummary,
  WorkspaceDeletionRetentionException,
  WorkspaceDeletionRetentionReason,
} from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  WorkspaceDeletionRequest,
  WorkspaceDeletionSnapshot,
} from "../model/workspace-deletion.js";

export type WorkspaceDeletionObjectStoreKind =
  | "case_capture"
  | "case_evidence"
  | "license_signature_artifact"
  | "monitoring_billing_source"
  | "vault_public"
  | "vault_source";

export interface WorkspaceDeletionObject {
  action: "delete" | "retain";
  attempts: number;
  lastError?: string;
  objectKey: string;
  retentionReason?: WorkspaceDeletionRetentionReason;
  status: "deleted" | "failed" | "pending" | "retained";
  storeKind: WorkspaceDeletionObjectStoreKind;
  updatedAt: string;
}

export interface WorkspaceDeletionPlan {
  heldWorkIds: string[];
  inventory: WorkspaceDeletionInventorySummary;
  objects: WorkspaceDeletionObject[];
  retentionExceptions: WorkspaceDeletionRetentionException[];
}

export interface ClaimDueWorkspaceDeletionsInput {
  claimedUntil: string;
  failedBefore: string;
  limit: number;
  now: string;
  workerId: string;
}

export interface ClaimedWorkspaceDeletion {
  requestId: string;
  workspaceId: string;
}

export interface WorkspaceDeletionRepository {
  claimDue(
    input: ClaimDueWorkspaceDeletionsInput,
  ): Promise<ClaimedWorkspaceDeletion[]>;
  complete(
    request: WorkspaceDeletionRequest,
    heldWorkIds: string[],
    event: OutboxEvent,
    expectedUpdatedAt: string,
  ): Promise<void>;
  create(
    request: WorkspaceDeletionRequest,
    objects: WorkspaceDeletionObject[],
    event: OutboxEvent,
  ): Promise<void>;
  findActiveByWorkspace(
    workspaceId: string,
  ): Promise<WorkspaceDeletionSnapshot | null>;
  findById(
    workspaceId: string,
    requestId: string,
  ): Promise<WorkspaceDeletionSnapshot | null>;
  inventory(workspaceId: string, at: string): Promise<WorkspaceDeletionPlan>;
  listByWorkspace(workspaceId: string): Promise<WorkspaceDeletionSnapshot[]>;
  listObjects(
    workspaceId: string,
    requestId: string,
  ): Promise<WorkspaceDeletionObject[]>;
  markObjectDeleted(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    at: string,
  ): Promise<void>;
  markObjectFailed(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    error: string,
    at: string,
  ): Promise<void>;
  save(
    request: WorkspaceDeletionRequest,
    event: OutboxEvent,
    expectedUpdatedAt: string,
  ): Promise<void>;
}

export interface ObjectDeletionStore {
  deleteObject(objectKey: string): Promise<void>;
}
