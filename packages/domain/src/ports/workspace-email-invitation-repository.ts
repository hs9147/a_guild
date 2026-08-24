import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  WorkspaceEmailInvitation,
  WorkspaceEmailInvitationSnapshot,
} from "../model/workspace-email-invitation.js";
import type { WorkspaceMembershipResponse } from "@artist-guild/contracts";
import type { WorkspaceEmailInvitationDeliveryResponse } from "@artist-guild/contracts";

export interface BeginWorkspaceEmailInvitationDeliveryInput {
  attemptedAt: string;
  deliveryId: string;
  invitationId: string;
  provider: string;
  workspaceId: string;
}

export interface CompleteWorkspaceEmailInvitationDeliveryInput {
  deliveryId: string;
  providerMessageId: string;
  sentAt: string;
  workspaceId: string;
}

export interface FailWorkspaceEmailInvitationDeliveryInput {
  deliveryId: string;
  failureCode: string;
  failureMessage: string;
  failedAt: string;
  workspaceId: string;
}

export interface WorkspaceEmailInvitationRepository {
  beginDelivery(
    input: BeginWorkspaceEmailInvitationDeliveryInput,
    event: OutboxEvent,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse>;
  completeDelivery(
    input: CompleteWorkspaceEmailInvitationDeliveryInput,
    event: OutboxEvent,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse>;
  failDelivery(
    input: FailWorkspaceEmailInvitationDeliveryInput,
    event: OutboxEvent,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse>;
  accept(
    invitation: WorkspaceEmailInvitation,
    membership: WorkspaceMembershipResponse,
    events: readonly OutboxEvent[],
  ): Promise<WorkspaceEmailInvitationSnapshot>;
  create(
    invitation: WorkspaceEmailInvitation,
    events: readonly OutboxEvent[],
  ): Promise<void>;
  findAllByWorkspace(workspaceId: string): Promise<WorkspaceEmailInvitationSnapshot[]>;
  findById(workspaceId: string, invitationId: string): Promise<WorkspaceEmailInvitationSnapshot | null>;
  listDeliveries(workspaceId: string, invitationId: string): Promise<WorkspaceEmailInvitationDeliveryResponse[]>;
  save(invitation: WorkspaceEmailInvitation, events: readonly OutboxEvent[]): Promise<WorkspaceEmailInvitationSnapshot>;
}
