import type {
  OutboxEvent,
  OutboxEventType,
} from "../events/outbox-event.js";

export type InboxClaimResult =
  | "already_processed"
  | "busy"
  | "claimed";

export interface ClaimInboxEventInput {
  claimedUntil: string;
  consumerName: string;
  eventId: string;
  eventType: OutboxEventType;
  now: string;
  workerId: string;
  workspaceId: string;
}

export interface InboxRepository {
  claim(input: ClaimInboxEventInput): Promise<InboxClaimResult>;
  markCompleted(
    consumerName: string,
    eventId: string,
    workerId: string,
    processedAt: string,
  ): Promise<boolean>;
  markFailed(
    consumerName: string,
    eventId: string,
    workerId: string,
    error: string,
    failedAt: string,
  ): Promise<boolean>;
}

export type OutboxEventHandler = (
  event: OutboxEvent,
) => Promise<void>;
