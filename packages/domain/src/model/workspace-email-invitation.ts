import type {
  WorkspaceEmailInvitationResponse,
  WorkspaceInvitationStatus,
  WorkspaceRole,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";
import type { WorkspaceDependencies } from "./workspace.js";

type InviteeRole = Exclude<WorkspaceRole, "owner">;

export interface WorkspaceEmailInvitationSnapshot
  extends WorkspaceEmailInvitationResponse {
  tokenHash: string;
}

export interface CreateWorkspaceEmailInvitationCommand {
  createdBySubject: string;
  email: string;
  expiresAt: string;
  role: InviteeRole;
  tokenHash: string;
  workspaceId: string;
}

export class WorkspaceEmailInvitation {
  private constructor(private readonly state: WorkspaceEmailInvitationSnapshot) {}

  static create(
    command: CreateWorkspaceEmailInvitationCommand,
    dependencies: WorkspaceDependencies,
  ): WorkspaceEmailInvitation {
    const createdAt = dependencies.clock.now().toISOString();
    const expiresAt = timestamp(command.expiresAt, "초대 만료 시각");
    if (expiresAt <= createdAt) {
      throw new DomainValidationError("초대 만료 시각은 생성 시각보다 늦어야 합니다.");
    }
    return new WorkspaceEmailInvitation({
      createdAt,
      createdBySubject: requiredText(command.createdBySubject, "초대 생성 주체", 500),
      email: email(command.email),
      expiresAt,
      id: dependencies.ids.next(),
      role: inviteeRole(command.role),
      status: "pending",
      tokenHash: sha256(command.tokenHash),
      updatedAt: createdAt,
      workspaceId: requiredText(command.workspaceId, "작업공간 식별자", 200),
    });
  }

  static restore(snapshot: WorkspaceEmailInvitationSnapshot): WorkspaceEmailInvitation {
    return new WorkspaceEmailInvitation(structuredClone(snapshot));
  }

  accept(input: {
    acceptedAt: string;
    acceptedByEmail: string;
    acceptedBySubject: string;
  }): boolean {
    if (this.state.status === "accepted") return false;
    this.requirePending("수락");
    const acceptedAt = timestamp(input.acceptedAt, "초대 수락 시각");
    if (acceptedAt >= this.state.expiresAt) {
      throw new DomainConflictError("작업공간 초대가 만료되었습니다.");
    }
    const acceptedByEmail = email(input.acceptedByEmail);
    if (acceptedByEmail !== this.state.email) {
      throw new DomainValidationError("인증 이메일이 초대 대상 이메일과 일치하지 않습니다.");
    }
    this.state.acceptedAt = acceptedAt;
    this.state.acceptedByEmail = acceptedByEmail;
    this.state.acceptedBySubject = requiredText(input.acceptedBySubject, "초대 수락 주체", 500);
    this.state.status = "accepted";
    this.state.updatedAt = acceptedAt;
    return true;
  }

  cancel(cancelledAt: string): boolean {
    if (this.state.status === "cancelled") return false;
    this.requirePending("취소");
    const updatedAt = timestamp(cancelledAt, "초대 취소 시각");
    this.state.status = updatedAt >= this.state.expiresAt ? "expired" : "cancelled";
    this.state.updatedAt = updatedAt;
    return true;
  }

  snapshot(): WorkspaceEmailInvitationSnapshot {
    return structuredClone(this.state);
  }

  private requirePending(operation: string): void {
    if (this.state.status !== "pending") {
      throw new DomainConflictError(`대기 중인 작업공간 초대만 ${operation}할 수 있습니다.`);
    }
  }
}

export function presentWorkspaceEmailInvitation(
  snapshot: WorkspaceEmailInvitationSnapshot,
  now: Date,
): WorkspaceEmailInvitationResponse {
  const { tokenHash: _tokenHash, ...response } = structuredClone(snapshot);
  if (response.status === "pending" && now.toISOString() >= response.expiresAt) {
    response.status = "expired";
  }
  return response;
}

export function invitationEmail(value: string): string {
  return email(value);
}

function inviteeRole(value: WorkspaceRole): InviteeRole {
  if (value === "owner") {
    throw new DomainValidationError("작업공간 초대에는 소유자 역할을 지정할 수 없습니다.");
  }
  return value;
}

function email(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized) || normalized.length > 320) {
    throw new DomainValidationError("초대 이메일이 올바르지 않습니다.");
  }
  return normalized;
}

function sha256(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError("초대 토큰 해시가 올바르지 않습니다.");
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const result = new Date(value);
  if (Number.isNaN(result.getTime())) throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  return result.toISOString();
}

function requiredText(value: string, field: string, maximumLength: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximumLength) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}
