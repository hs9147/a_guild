import type { OutboxEvent } from "../events/outbox-event.js";
import type { Clock } from "../model/work.js";
import type {
  InboxRepository,
  OutboxEventHandler,
} from "../ports/inbox.js";

export type EventProcessingResult =
  | "busy"
  | "duplicate"
  | "processed";

export interface IdempotentEventConsumerOptions {
  leaseDurationMs?: number;
}

export class IdempotentEventConsumer {
  private readonly leaseDurationMs: number;

  constructor(
    private readonly repository: InboxRepository,
    private readonly handler: OutboxEventHandler,
    private readonly clock: Clock,
    private readonly consumerName: string,
    private readonly workerId: string,
    options: IdempotentEventConsumerOptions = {},
  ) {
    this.leaseDurationMs = positiveInteger(
      options.leaseDurationMs,
      60_000,
    );
  }

  async process(event: OutboxEvent): Promise<EventProcessingResult> {
    const startedAt = this.clock.now();
    const claim = await this.repository.claim({
      claimedUntil: new Date(
        startedAt.getTime() + this.leaseDurationMs,
      ).toISOString(),
      consumerName: this.consumerName,
      eventId: event.id,
      eventType: event.type,
      now: startedAt.toISOString(),
      workerId: this.workerId,
      workspaceId: event.workspaceId,
    });

    if (claim === "already_processed") {
      return "duplicate";
    }

    if (claim === "busy") {
      return "busy";
    }

    try {
      await this.handler(event);
      const completed = await this.repository.markCompleted(
        this.consumerName,
        event.id,
        this.workerId,
        this.clock.now().toISOString(),
      );

      if (!completed) {
        throw new Error("이벤트 처리 claim을 잃었습니다.");
      }

      return "processed";
    } catch (error) {
      await this.repository.markFailed(
        this.consumerName,
        event.id,
        this.workerId,
        errorMessage(error),
        this.clock.now().toISOString(),
      );
      throw error;
    }
  }
}

function errorMessage(error: unknown): string {
  const message =
    error instanceof Error ? error.message : String(error);
  return message.slice(0, 2_000);
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
): number {
  return value !== undefined && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}
