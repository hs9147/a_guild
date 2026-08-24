import type {
  WorkspaceMembershipResponse,
  WorkspaceMembershipView,
  WorkspaceOwnershipTransferResponse,
  WorkspaceResponse,
  WorkspaceRole,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
} from "../errors.js";
import {
  createWorkspace,
  createWorkspaceMembership,
  type CreateWorkspaceCommand,
  type WorkspaceDependencies,
} from "../model/workspace.js";
import type { WorkspaceRepository } from "../ports/workspace-repository.js";

export type WorkspacePermission =
  | "manage_audit"
  | "manage_billing"
  | "manage_members"
  | "read"
  | "write";

const ROLE_PERMISSIONS: Record<
  WorkspaceRole,
  readonly WorkspacePermission[]
> = {
  admin: ["read", "write", "manage_members", "manage_billing", "manage_audit"],
  editor: ["read", "write"],
  owner: ["read", "write", "manage_members", "manage_billing", "manage_audit"],
  support: ["read"],
  viewer: ["read"],
};

export class WorkspaceService {
  constructor(
    private readonly repository: WorkspaceRepository,
    private readonly dependencies: WorkspaceDependencies,
  ) {}

  async create(command: CreateWorkspaceCommand): Promise<WorkspaceResponse> {
    const result = createWorkspace(command, this.dependencies);
    await this.repository.create(result.workspace, result.membership);
    return result.workspace;
  }

  listForSubject(subject: string): Promise<WorkspaceMembershipView[]> {
    return this.repository.listBySubject(subject.trim());
  }

  async requirePermission(
    workspaceId: string,
    subject: string,
    permission: WorkspacePermission,
  ): Promise<WorkspaceMembershipResponse> {
    await this.requireAccessible(workspaceId);
    const membership = await this.repository.findMembership(
      workspaceId,
      subject,
    );

    if (
      !membership ||
      !ROLE_PERMISSIONS[membership.role].includes(permission)
    ) {
      throw new DomainForbiddenError(
        "이 작업공간에서 요청한 작업을 수행할 권한이 없습니다.",
      );
    }

    return membership;
  }

  async requireAccessible(workspaceId: string): Promise<void> {
    const workspace = await this.repository.findById(workspaceId);
    if (workspace && workspace.status !== "active") {
      throw new DomainConflictError(
        workspace.status === "pending_deletion"
          ? "삭제 예약된 작업공간에서는 일반 업무를 수행할 수 없습니다."
          : "삭제 완료된 작업공간에는 접근할 수 없습니다.",
      );
    }
  }

  async listMemberships(
    workspaceId: string,
    actorSubject: string,
  ): Promise<WorkspaceMembershipResponse[]> {
    await this.requirePermission(
      workspaceId,
      actorSubject,
      "manage_members",
    );
    return this.repository.listMemberships(workspaceId);
  }

  async upsertMembership(
    workspaceId: string,
    actorSubject: string,
    subject: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMembershipResponse> {
    const actor = await this.requirePermission(
      workspaceId,
      actorSubject,
      "manage_members",
    );
    const workspace = await this.repository.findById(workspaceId);

    if (!workspace) {
      throw new DomainNotFoundError("작업공간을 찾을 수 없습니다.");
    }

    const existing = await this.repository.findMembership(
      workspaceId,
      subject.trim(),
    );

    if (role === "owner" && existing?.role !== "owner") {
      throw new DomainForbiddenError(
        "소유자 지정은 전용 소유권 이전 절차를 사용해야 합니다.",
      );
    }

    if (actor.role !== "owner" && existing?.role === "owner") {
      throw new DomainForbiddenError(
        "소유자 역할은 작업공간 소유자만 관리할 수 있습니다.",
      );
    }

    if (existing?.role === "owner" && role !== "owner") {
      throw new DomainForbiddenError(
        "소유자 멤버십은 역할 변경으로 제거할 수 없습니다.",
      );
    }

    const membership = createWorkspaceMembership(
      workspaceId,
      subject,
      role,
      this.dependencies,
      existing ?? undefined,
    );
    await this.repository.saveMembership(membership);
    return membership;
  }

  async removeMembership(
    workspaceId: string,
    actorSubject: string,
    subject: string,
  ): Promise<void> {
    const actor = await this.requirePermission(
      workspaceId,
      actorSubject,
      "manage_members",
    );
    const target = await this.repository.findMembership(
      workspaceId,
      subject.trim(),
    );
    if (!target) throw new DomainNotFoundError("작업공간 멤버십을 찾을 수 없습니다.");
    if (target.role === "owner") {
      throw new DomainForbiddenError(
        "소유자 멤버십은 삭제할 수 없습니다. 먼저 소유권을 이전해야 합니다.",
      );
    }
    if (actor.role !== "owner" && target.role === "admin") {
      throw new DomainForbiddenError("관리자 멤버십은 소유자만 삭제할 수 있습니다.");
    }
    const deleted = await this.repository.deleteMembership(
      workspaceId,
      target.subject,
    );
    if (!deleted) throw new DomainConflictError("멤버십이 이미 변경되었습니다.");
  }

  async transferOwnership(
    workspaceId: string,
    actorSubject: string,
    newOwnerSubject: string,
    confirmation: string,
  ): Promise<WorkspaceOwnershipTransferResponse> {
    const actor = await this.requirePermission(
      workspaceId,
      actorSubject,
      "manage_members",
    );
    if (actor.role !== "owner") {
      throw new DomainForbiddenError("작업공간 소유자만 소유권을 이전할 수 있습니다.");
    }
    if (confirmation.trim() !== workspaceId) {
      throw new DomainForbiddenError("소유권 이전 확인 문자열이 일치하지 않습니다.");
    }
    const normalizedNewOwner = newOwnerSubject.trim();
    if (!normalizedNewOwner || normalizedNewOwner === actor.subject) {
      throw new DomainConflictError("다른 기존 멤버에게만 소유권을 이전할 수 있습니다.");
    }
    const target = await this.repository.findMembership(
      workspaceId,
      normalizedNewOwner,
    );
    if (!target) {
      throw new DomainNotFoundError("새 소유자는 기존 작업공간 멤버여야 합니다.");
    }
    const transferredAt = this.dependencies.clock.now().toISOString();
    const result = await this.repository.transferOwnership({
      at: transferredAt,
      currentOwnerSubject: actor.subject,
      newOwnerSubject: target.subject,
      workspaceId,
    });
    return {
      ...result,
      transferredAt,
      workspaceId,
    };
  }
}
