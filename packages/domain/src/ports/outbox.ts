import type { OutboxEvent } from "../events/outbox-event.js";

export interface ClaimedOutboxEvent extends OutboxEvent {
  attempts: number;
}

export interface ClaimOutboxEventsInput {
  claimedUntil: string;
  limit: number;
  now: string;
  workerId: string;
}

export interface OutboxRepository {
  claim(
    input: ClaimOutboxEventsInput,
  ): Promise<ClaimedOutboxEvent[]>;
  markFailed(
    eventId: string,
    workerId: string,
    error: string,
    availableAt: string,
  ): Promise<boolean>;
  markPublished(
    eventId: string,
    workerId: string,
    publishedAt: string,
  ): Promise<boolean>;
}

export interface OutboxPublisher {
  publish(event: OutboxEvent): Promise<void>;
}
