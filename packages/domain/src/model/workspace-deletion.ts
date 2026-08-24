import type {
  WorkspaceDeletionInventorySummary,
  WorkspaceDeletionRequestResponse,
  WorkspaceDeletionRetentionException,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";

export type WorkspaceDeletionSnapshot =
  WorkspaceDeletionRequestResponse & {
    requestedBySubjectHash: string;
  };

export interface CreateWorkspaceDeletionInput {
  id: string;
  inventory: WorkspaceDeletionInventorySummary;
  policyVersion: string;
  requestedAt: string;
  requestedBySubjectHash: string;
  retentionExceptions: WorkspaceDeletionRetentionException[];
  scheduledFor: string;
  workspaceId: string;
}

export class WorkspaceDeletionRequest {
  private constructor(private readonly state: WorkspaceDeletionSnapshot) {}

  static create(input: CreateWorkspaceDeletionInput): WorkspaceDeletionRequest {
    const createdAt = timestamp(input.requestedAt, "삭제 요청 시각");
    const scheduledFor = timestamp(input.scheduledFor, "삭제 예정 시각");
    if (scheduledFor < createdAt) {
      throw new DomainValidationError(
        "삭제 예정 시각은 요청 시각보다 빠를 수 없습니다.",
      );
    }
    validateInventory(input.inventory);
    return new WorkspaceDeletionRequest({
      attempts: 0,
      createdAt,
      id: required(input.id, "삭제 요청 식별자", 200),
      inventory: structuredClone(input.inventory),
      policyVersion: required(input.policyVersion, "보존 정책 버전", 100),
      requestedBySubjectHash: sha256(input.requestedBySubjectHash),
      retentionExceptions: structuredClone(input.retentionExceptions),
      scheduledFor,
      status: "scheduled",
      updatedAt: createdAt,
      workspaceId: required(input.workspaceId, "작업공간 식별자", 200),
    });
  }

  static restore(snapshot: WorkspaceDeletionSnapshot): WorkspaceDeletionRequest {
    return new WorkspaceDeletionRequest(structuredClone(snapshot));
  }

  cancel(at: Date): void {
    if (this.state.status === "cancelled") return;
    if (this.state.status !== "scheduled" && this.state.status !== "failed") {
      throw new DomainConflictError(
        "예약 또는 실패 상태의 삭제 요청만 취소할 수 있습니다.",
      );
    }
    const now = at.toISOString();
    this.state.cancelledAt = now;
    this.state.status = "cancelled";
    this.state.updatedAt = now;
    delete this.state.lastError;
  }

  start(at: Date): void {
    if (this.state.status !== "scheduled" && this.state.status !== "failed") {
      throw new DomainConflictError("실행할 수 없는 삭제 요청 상태입니다.");
    }
    if (at.toISOString() < this.state.scheduledFor) {
      throw new DomainConflictError("삭제 유예 기간이 아직 끝나지 않았습니다.");
    }
    const now = at.toISOString();
    this.state.attempts += 1;
    this.state.startedAt = now;
    this.state.status = "executing";
    this.state.updatedAt = now;
    delete this.state.lastError;
  }

  fail(error: string, at: Date): void {
    if (this.state.status !== "executing") {
      throw new DomainConflictError("실행 중인 삭제 요청만 실패 처리할 수 있습니다.");
    }
    this.state.lastError = required(error, "삭제 실패 원인", 2_000);
    this.state.status = "failed";
    this.state.updatedAt = at.toISOString();
  }

  complete(at: Date): void {
    if (this.state.status !== "executing") {
      throw new DomainConflictError("실행 중인 삭제 요청만 완료할 수 있습니다.");
    }
    const now = at.toISOString();
    this.state.completedAt = now;
    this.state.backupDeletionProof = {
      attempts: 0,
      boundaryAt: now,
      blockingRecoveryPointCount: 0,
      status: "pending",
    };
    this.state.status = "completed";
    this.state.updatedAt = now;
    delete this.state.lastError;
  }

  snapshot(): WorkspaceDeletionSnapshot {
    return structuredClone(this.state);
  }

  response(): WorkspaceDeletionRequestResponse {
    const { requestedBySubjectHash: _hash, ...response } = this.snapshot();
    return response;
  }
}

function validateInventory(value: WorkspaceDeletionInventorySummary): void {
  const counts = Object.values(value);
  if (
    counts.some((count) => !Number.isSafeInteger(count) || count < 0) ||
    value.totalObjects !== value.deletableObjects + value.retainedObjects ||
    value.totalWorks !== value.deletableWorks + value.retainedWorks
  ) {
    throw new DomainValidationError("삭제 대상 집계가 올바르지 않습니다.");
  }
}

function required(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function sha256(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError("요청 주체 해시가 올바르지 않습니다.");
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return parsed.toISOString();
}
