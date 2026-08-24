import type {
  WorkspaceMembershipResponse,
  WorkspaceMembershipView,
  WorkspaceResponse,
  WorkspaceStatus,
} from "@artist-guild/contracts";

export interface WorkspaceRepository {
  create(
    workspace: WorkspaceResponse,
    ownerMembership: WorkspaceMembershipResponse,
  ): Promise<void>;
  findById(workspaceId: string): Promise<WorkspaceResponse | null>;
  findMembership(
    workspaceId: string,
    subject: string,
  ): Promise<WorkspaceMembershipResponse | null>;
  deleteMembership(workspaceId: string, subject: string): Promise<boolean>;
  listBySubject(subject: string): Promise<WorkspaceMembershipView[]>;
  listMemberships(
    workspaceId: string,
  ): Promise<WorkspaceMembershipResponse[]>;
  saveMembership(membership: WorkspaceMembershipResponse): Promise<void>;
  transferOwnership(input: {
    at: string;
    currentOwnerSubject: string;
    newOwnerSubject: string;
    workspaceId: string;
  }): Promise<{
    newOwner: WorkspaceMembershipResponse;
    previousOwner: WorkspaceMembershipResponse;
  }>;
  setDeletionLifecycle(
    workspaceId: string,
    status: WorkspaceStatus,
    requestId: string | undefined,
    at: string,
  ): Promise<void>;
}
