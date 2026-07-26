import type {
  WorkspaceMembershipResponse,
  WorkspaceMembershipView,
  WorkspaceResponse,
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
}
