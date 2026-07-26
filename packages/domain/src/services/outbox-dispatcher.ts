import type { Clock } from "../model/work.js";
import type {
  ClaimedOutboxEvent,
  OutboxPublisher,
  OutboxRepository,
} from "../ports/outbox.js";

export interface OutboxDispatcherOptions {
  batchSize?: number;
  leaseDurationMs?: number;
  maxRetryDelayMs?: number;
  retryBaseDelayMs?: number;
}

export interface OutboxDispatchResult {
  claimed: number;
  failed: number;
  published: number;
}

export class OutboxDispatcher {
  private readonly batchSize: number;
  private readonly leaseDurationMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly retryBaseDelayMs: number;

  constructor(
    private readonly repository: OutboxRepository,
    private readonly publisher: OutboxPublisher,
    private readonly clock: Clock,
    private readonly workerId: string,
    options: OutboxDispatcherOptions = {},
  ) {
    this.batchSize = positiveInteger(options.batchSize, 50);
    this.leaseDurationMs = positiveInteger(
      options.leaseDurationMs,
      30_000,
    );
    this.maxRetryDelayMs = positiveInteger(
      options.maxRetryDelayMs,
      15 * 60_000,
    );
    this.retryBaseDelayMs = positiveInteger(
      options.retryBaseDelayMs,
      1_000,
    );
  }

  async dispatchBatch(): Promise<OutboxDispatchResult> {
    const startedAt = this.clock.now();
    const events = await this.repository.claim({
      claimedUntil: new Date(
        startedAt.getTime() + this.leaseDurationMs,
      ).toISOString(),
      limit: this.batchSize,
      now: startedAt.toISOString(),
      workerId: this.workerId,
    });
    const result: OutboxDispatchResult = {
      claimed: events.length,
      failed: 0,
      published: 0,
    };

    for (const event of events) {
      await this.dispatchOne(event, result);
    }

    return result;
  }

  private async dispatchOne(
    event: ClaimedOutboxEvent,
    result: OutboxDispatchResult,
  ): Promise<void> {
    try {
      await this.publisher.publish(event);
      const marked = await this.repository.markPublished(
        event.id,
        this.workerId,
        this.clock.now().toISOString(),
      );

      if (marked) {
        result.published += 1;
      } else {
        result.failed += 1;
      }
    } catch (error) {
      const failedAt = this.clock.now();
      const retryDelay = Math.min(
        this.retryBaseDelayMs * 2 ** Math.max(event.attempts - 1, 0),
        this.maxRetryDelayMs,
      );

      await this.repository.markFailed(
        event.id,
        this.workerId,
        errorMessage(error),
        new Date(failedAt.getTime() + retryDelay).toISOString(),
      );
      result.failed += 1;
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
