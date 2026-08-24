import type {
  WorkspaceSupportAccessGrantResponse,
  WorkspaceSupportAccessStatus,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainValidationError } from "../errors.js";
import type { WorkspaceDependencies } from "./workspace.js";

export type WorkspaceSupportAccessGrantSnapshot = WorkspaceSupportAccessGrantResponse;

export class WorkspaceSupportAccessGrant {
  private constructor(private readonly state: WorkspaceSupportAccessGrantSnapshot) {}

  static create(
    input: {
      createdBySubject: string;
      expiresAt: string;
      reason: string;
      supportSubject: string;
      workspaceId: string;
    },
    dependencies: WorkspaceDependencies,
  ): WorkspaceSupportAccessGrant {
    const createdAt = dependencies.clock.now().toISOString();
    const expiresAt = timestamp(input.expiresAt, "Support 접근 만료 시각");
    if (expiresAt <= createdAt) {
      throw new DomainValidationError("Support 접근 만료 시각은 생성 시각보다 늦어야 합니다.");
    }
    return new WorkspaceSupportAccessGrant({
      createdAt,
      createdBySubject: text(input.createdBySubject, "승인 주체", 500),
      expiresAt,
      id: dependencies.ids.next(),
      reason: text(input.reason, "승인 사유", 1_000),
      status: "active",
      supportSubject: text(input.supportSubject, "Support 주체", 500),
      updatedAt: createdAt,
      workspaceId: text(input.workspaceId, "작업공간 식별자", 200),
    });
  }

  static restore(snapshot: WorkspaceSupportAccessGrantSnapshot): WorkspaceSupportAccessGrant {
    return new WorkspaceSupportAccessGrant(structuredClone(snapshot));
  }

  revoke(input: { revokedAt: string; revokedBySubject: string }): boolean {
    if (this.state.status === "revoked") return false;
    if (this.state.status !== "active") {
      throw new DomainConflictError("활성 Support 접근만 철회할 수 있습니다.");
    }
    const revokedAt = timestamp(input.revokedAt, "Support 접근 철회 시각");
    if (revokedAt >= this.state.expiresAt) {
      this.state.status = "expired";
      this.state.updatedAt = revokedAt;
      return true;
    }
    this.state.revokedAt = revokedAt;
    this.state.revokedBySubject = text(input.revokedBySubject, "철회 주체", 500);
    this.state.status = "revoked";
    this.state.updatedAt = revokedAt;
    return true;
  }

  snapshot(): WorkspaceSupportAccessGrantSnapshot {
    return structuredClone(this.state);
  }
}

export function presentWorkspaceSupportAccessGrant(
  snapshot: WorkspaceSupportAccessGrantSnapshot,
  now: Date,
): WorkspaceSupportAccessGrantResponse {
  const response = structuredClone(snapshot);
  if (response.status === "active" && now.toISOString() >= response.expiresAt) {
    response.status = "expired";
  }
  return response;
}

export function hasActiveSupportAccess(
  snapshot: WorkspaceSupportAccessGrantSnapshot,
  now: Date,
): boolean {
  return snapshot.status === "active" && now.toISOString() < snapshot.expiresAt;
}

function timestamp(value: string, field: string): string {
  const result = new Date(value);
  if (Number.isNaN(result.getTime())) throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  return result.toISOString();
}

function text(value: string, field: string, maximumLength: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximumLength) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}
