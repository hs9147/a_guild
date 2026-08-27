import type {
  WorkspaceMembershipResponse,
  WorkspaceResponse,
  WorkspaceRole,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { WorkDependencies } from "./work.js";

export type WorkspaceDependencies = WorkDependencies;

export interface CreateWorkspaceCommand {
  name: string;
  /**
   * 이 작업공간이 곧 그 파티다 — **길드의 모든 주체는 파티다**(주관자 확정).
   *
   * society의 파티 id를 **불투명 참조**로 든다. 길드는 그 너머를 모르고,
   * 그것이 유효한 파티인지 묻지 않는다 — 물으려면 society에 표면이 필요하고,
   * 그 결합은 «a_guild는 참조 제공자»라는 계약과 어긋난다.
   */
  partyRef: string;
  subject: string;
}

export interface CreateWorkspaceResult {
  membership: WorkspaceMembershipResponse;
  workspace: WorkspaceResponse;
}

export function createWorkspace(
  command: CreateWorkspaceCommand,
  dependencies: WorkspaceDependencies,
): CreateWorkspaceResult {
  const name = normalizeRequired(command.name, "작업공간 이름");
  const partyRef = normalizeRequired(command.partyRef, "파티 식별자");
  const subject = normalizeRequired(command.subject, "사용자 식별자");
  const now = dependencies.clock.now().toISOString();
  const workspaceId = dependencies.ids.next();

  return {
    membership: {
      createdAt: now,
      role: "owner",
      subject,
      updatedAt: now,
      workspaceId,
    },
    workspace: {
      createdAt: now,
      createdBySubject: subject,
      partyRef,
      id: workspaceId,
      name,
      status: "active",
      updatedAt: now,
    },
  };
}

export function createWorkspaceMembership(
  workspaceId: string,
  subject: string,
  role: WorkspaceRole,
  dependencies: WorkspaceDependencies,
  existing?: WorkspaceMembershipResponse,
): WorkspaceMembershipResponse {
  const normalizedWorkspaceId = normalizeRequired(
    workspaceId,
    "작업공간 식별자",
  );
  const normalizedSubject = normalizeRequired(subject, "사용자 식별자");
  const now = dependencies.clock.now().toISOString();

  return {
    createdAt: existing?.createdAt ?? now,
    role,
    subject: normalizedSubject,
    updatedAt: now,
    workspaceId: normalizedWorkspaceId,
  };
}

function normalizeRequired(value: string, field: string): string {
  const normalized = value.trim();

  if (normalized.length === 0) {
    throw new DomainValidationError(`${field}가 필요합니다.`);
  }

  return normalized;
}
