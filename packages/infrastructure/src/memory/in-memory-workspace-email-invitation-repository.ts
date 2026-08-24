import {
  DomainConflictError,
  type OutboxEvent,
  type WorkspaceEmailInvitation,
  type WorkspaceEmailInvitationRepository,
  type WorkspaceEmailInvitationSnapshot,
} from "@artist-guild/domain";
import type {
  WorkspaceEmailInvitationDeliveryResponse,
  WorkspaceMembershipResponse,
} from "@artist-guild/contracts";

import { InMemoryWorkspaceRepository } from "./in-memory-workspace-repository.js";

export class InMemoryWorkspaceEmailInvitationRepository
  implements WorkspaceEmailInvitationRepository
{
  private readonly invitations = new Map<string, WorkspaceEmailInvitationSnapshot>();
  private readonly deliveries = new Map<
    string,
    WorkspaceEmailInvitationDeliveryResponse
  >();
  readonly recordedEvents: OutboxEvent[] = [];

  constructor(private readonly workspaces: InMemoryWorkspaceRepository) {}

  async beginDelivery(input: {
    attemptedAt: string;
    deliveryId: string;
    invitationId: string;
    provider: string;
    workspaceId: string;
  }, event: OutboxEvent): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    const invitation = this.invitations.get(input.invitationId);
    if (!invitation || invitation.workspaceId !== input.workspaceId) {
      throw new DomainConflictError("전달할 작업공간 이메일 초대를 찾을 수 없습니다.");
    }
    const current = await this.listDeliveries(
      input.workspaceId,
      input.invitationId,
    );
    if (current.some((item) => item.status === "sending")) {
      throw new DomainConflictError("작업공간 이메일 초대가 이미 전달 중입니다.");
    }
    const delivery: WorkspaceEmailInvitationDeliveryResponse = {
      attemptNumber: current.length + 1,
      attemptedAt: input.attemptedAt,
      id: input.deliveryId,
      invitationId: input.invitationId,
      provider: input.provider,
      status: "sending",
      updatedAt: input.attemptedAt,
      workspaceId: input.workspaceId,
    };
    this.deliveries.set(delivery.id, structuredClone(delivery));
    this.recordedEvents.push(structuredClone(event));
    return structuredClone(delivery);
  }

  async completeDelivery(input: {
    deliveryId: string;
    providerMessageId: string;
    sentAt: string;
    workspaceId: string;
  }, event: OutboxEvent): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    const delivery = this.requireSendingDelivery(
      input.workspaceId,
      input.deliveryId,
    );
    delivery.providerMessageId = input.providerMessageId;
    delivery.sentAt = input.sentAt;
    delivery.status = "sent";
    delivery.updatedAt = input.sentAt;
    this.deliveries.set(delivery.id, structuredClone(delivery));
    this.recordedEvents.push(structuredClone(event));
    return structuredClone(delivery);
  }

  async failDelivery(input: {
    deliveryId: string;
    failureCode: string;
    failureMessage: string;
    failedAt: string;
    workspaceId: string;
  }, event: OutboxEvent): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    const delivery = this.requireSendingDelivery(
      input.workspaceId,
      input.deliveryId,
    );
    delivery.failureCode = input.failureCode;
    delivery.failureMessage = input.failureMessage;
    delivery.status = "failed";
    delivery.updatedAt = input.failedAt;
    this.deliveries.set(delivery.id, structuredClone(delivery));
    this.recordedEvents.push(structuredClone(event));
    return structuredClone(delivery);
  }

  async listDeliveries(workspaceId: string, invitationId: string) {
    return [...this.deliveries.values()]
      .filter(
        (item) =>
          item.workspaceId === workspaceId &&
          item.invitationId === invitationId,
      )
      .sort((left, right) => left.attemptNumber - right.attemptNumber)
      .map((item) => structuredClone(item));
  }

  async create(invitation: WorkspaceEmailInvitation, events: readonly OutboxEvent[]): Promise<void> {
    const snapshot = invitation.snapshot();
    this.invitations.set(snapshot.id, structuredClone(snapshot));
    this.recordedEvents.push(...structuredClone(events));
  }

  async findAllByWorkspace(workspaceId: string): Promise<WorkspaceEmailInvitationSnapshot[]> {
    return [...this.invitations.values()]
      .filter((item) => item.workspaceId === workspaceId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
      .map((item) => structuredClone(item));
  }

  async findById(workspaceId: string, invitationId: string): Promise<WorkspaceEmailInvitationSnapshot | null> {
    const invitation = this.invitations.get(invitationId);
    return invitation?.workspaceId === workspaceId ? structuredClone(invitation) : null;
  }

  async save(invitation: WorkspaceEmailInvitation, events: readonly OutboxEvent[]): Promise<WorkspaceEmailInvitationSnapshot> {
    const snapshot = invitation.snapshot();
    const stored = this.invitations.get(snapshot.id);
    if (!stored || stored.workspaceId !== snapshot.workspaceId) {
      throw new DomainConflictError("저장할 작업공간 이메일 초대를 찾을 수 없습니다.");
    }
    this.invitations.set(snapshot.id, structuredClone(snapshot));
    this.recordedEvents.push(...structuredClone(events));
    return structuredClone(snapshot);
  }

  async accept(
    invitation: WorkspaceEmailInvitation,
    membership: WorkspaceMembershipResponse,
    events: readonly OutboxEvent[],
  ): Promise<WorkspaceEmailInvitationSnapshot> {
    const snapshot = invitation.snapshot();
    const stored = this.invitations.get(snapshot.id);
    if (!stored || stored.workspaceId !== snapshot.workspaceId || stored.status !== "pending") {
      throw new DomainConflictError("작업공간 이메일 초대가 이미 처리되었습니다.");
    }
    await this.workspaces.saveMembership(membership);
    this.invitations.set(snapshot.id, structuredClone(snapshot));
    this.recordedEvents.push(...structuredClone(events));
    return structuredClone(snapshot);
  }

  private requireSendingDelivery(workspaceId: string, deliveryId: string) {
    const delivery = this.deliveries.get(deliveryId);
    if (delivery?.workspaceId !== workspaceId || delivery.status !== "sending") {
      throw new DomainConflictError(
        "처리 중인 작업공간 이메일 초대 전달을 찾을 수 없습니다.",
      );
    }
    return structuredClone(delivery);
  }
}
