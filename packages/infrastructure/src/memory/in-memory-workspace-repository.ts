import type {
  WorkspaceMembershipResponse,
  WorkspaceMembershipView,
  WorkspaceResponse,
  WorkspaceStatus,
} from "@artist-guild/contracts";
import type { WorkspaceRepository } from "@artist-guild/domain";

export class InMemoryWorkspaceRepository implements WorkspaceRepository {
  private readonly memberships = new Map<
    string,
    WorkspaceMembershipResponse
  >();
  private readonly workspaces = new Map<string, WorkspaceResponse>();

  async create(
    workspace: WorkspaceResponse,
    ownerMembership: WorkspaceMembershipResponse,
  ): Promise<void> {
    this.workspaces.set(workspace.id, structuredClone(workspace));
    this.memberships.set(
      membershipKey(ownerMembership.workspaceId, ownerMembership.subject),
      structuredClone(ownerMembership),
    );
  }

  async findById(workspaceId: string): Promise<WorkspaceResponse | null> {
    const workspace = this.workspaces.get(workspaceId);
    return workspace ? structuredClone(workspace) : null;
  }

  async findMembership(
    workspaceId: string,
    subject: string,
  ): Promise<WorkspaceMembershipResponse | null> {
    const membership = this.memberships.get(
      membershipKey(workspaceId, subject),
    );
    return membership ? structuredClone(membership) : null;
  }

  async deleteMembership(workspaceId: string, subject: string): Promise<boolean> {
    return this.memberships.delete(membershipKey(workspaceId, subject));
  }

  async listBySubject(subject: string): Promise<WorkspaceMembershipView[]> {
    return [...this.memberships.values()]
      .filter((membership) => membership.subject === subject)
      .flatMap((membership) => {
        const workspace = this.workspaces.get(membership.workspaceId);
        return workspace
          ? [
              {
                membership: structuredClone(membership),
                workspace: structuredClone(workspace),
              },
            ]
          : [];
      })
      .sort((left, right) =>
        right.workspace.updatedAt.localeCompare(left.workspace.updatedAt),
      );
  }

  async listMemberships(
    workspaceId: string,
  ): Promise<WorkspaceMembershipResponse[]> {
    return [...this.memberships.values()]
      .filter((membership) => membership.workspaceId === workspaceId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((membership) => structuredClone(membership));
  }

  async saveMembership(
    membership: WorkspaceMembershipResponse,
  ): Promise<void> {
    this.memberships.set(
      membershipKey(membership.workspaceId, membership.subject),
      structuredClone(membership),
    );
  }

  async transferOwnership(input: {
    at: string;
    currentOwnerSubject: string;
    newOwnerSubject: string;
    workspaceId: string;
  }): Promise<{
    newOwner: WorkspaceMembershipResponse;
    previousOwner: WorkspaceMembershipResponse;
  }> {
    const currentKey = membershipKey(input.workspaceId, input.currentOwnerSubject);
    const nextKey = membershipKey(input.workspaceId, input.newOwnerSubject);
    const current = this.memberships.get(currentKey);
    const next = this.memberships.get(nextKey);
    if (!current || current.role !== "owner" || !next || next.role === "owner") {
      throw new Error("ownership transfer state conflict");
    }
    const previousOwner = { ...current, role: "admin" as const, updatedAt: input.at };
    const newOwner = { ...next, role: "owner" as const, updatedAt: input.at };
    this.memberships.set(currentKey, previousOwner);
    this.memberships.set(nextKey, newOwner);
    return {
      newOwner: structuredClone(newOwner),
      previousOwner: structuredClone(previousOwner),
    };
  }

  async setDeletionLifecycle(
    workspaceId: string,
    status: WorkspaceStatus,
    requestId: string | undefined,
    at: string,
  ): Promise<void> {
    const workspace = this.workspaces.get(workspaceId);
    if (!workspace) return;
    workspace.status = status;
    workspace.updatedAt = at;
    if (requestId) workspace.deletionRequestId = requestId;
    else delete workspace.deletionRequestId;
    if (status === "deleted") {
      workspace.deletedAt = at;
      workspace.name = "Deleted workspace";
      workspace.createdBySubject = "deleted";
      for (const [key, membership] of this.memberships) {
        if (membership.workspaceId === workspaceId) this.memberships.delete(key);
      }
    } else {
      delete workspace.deletedAt;
    }
  }
}

function membershipKey(workspaceId: string, subject: string): string {
  return `${workspaceId}\u0000${subject}`;
}
