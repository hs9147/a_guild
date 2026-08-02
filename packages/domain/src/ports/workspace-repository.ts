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
  listBySubject(subject: string): Promise<WorkspaceMembershipView[]>;
  listMemberships(
    workspaceId: string,
  ): Promise<WorkspaceMembershipResponse[]>;
  saveMembership(membership: WorkspaceMembershipResponse): Promise<void>;
  setDeletionLifecycle(
    workspaceId: string,
    status: WorkspaceStatus,
    requestId: string | undefined,
    at: string,
  ): Promise<void>;
}
