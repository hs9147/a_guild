import type { Clock } from "../model/work.js";
import type { VaultFormatValidationBackfillRepository } from "../ports/vault-format-validation-backfill-repository.js";
import type {
  EventProcessingResult,
  IdempotentEventConsumer,
} from "./idempotent-event-consumer.js";

export interface VaultFormatValidationBackfillOptions {
  batchSize?: number;
  maxAttempts?: number;
  onError?: (error: unknown, eventId: string) => void;
  retryDelayMs?: number;
}

export interface VaultFormatValidationBackfillResult {
  busy: number;
  candidates: number;
  duplicates: number;
  failed: number;
  processed: number;
}

export class VaultFormatValidationBackfill {
  private readonly batchSize: number;
  private readonly onError:
    | VaultFormatValidationBackfillOptions["onError"]
    | undefined;
  private readonly retryDelayMs: number;
  private readonly maxAttempts: number;

  constructor(
    private readonly repository: VaultFormatValidationBackfillRepository,
    private readonly processor: Pick<
      IdempotentEventConsumer,
      "process"
    >,
    private readonly clock: Clock,
    private readonly consumerName: string,
    options: VaultFormatValidationBackfillOptions = {},
  ) {
    this.batchSize = positiveInteger(options.batchSize, 10);
    this.onError = options.onError;
    this.maxAttempts = positiveInteger(options.maxAttempts, 5);
    this.retryDelayMs = positiveInteger(
      options.retryDelayMs,
      30_000,
    );
  }

  async processBatch(): Promise<VaultFormatValidationBackfillResult> {
    const events = await this.repository.findReady({
      consumerName: this.consumerName,
      limit: this.batchSize,
      maxAttempts: this.maxAttempts,
      now: this.clock.now().toISOString(),
      retryDelayMs: this.retryDelayMs,
    });
    const result: VaultFormatValidationBackfillResult = {
      busy: 0,
      candidates: events.length,
      duplicates: 0,
      failed: 0,
      processed: 0,
    };

    for (const event of events) {
      try {
        const processingResult =
          await this.processor.process(event);
        incrementResult(result, processingResult);
      } catch (error) {
        result.failed += 1;
        this.onError?.(error, event.id);
      }
    }

    return result;
  }
}

function incrementResult(
  result: VaultFormatValidationBackfillResult,
  processingResult: EventProcessingResult,
): void {
  if (processingResult === "busy") {
    result.busy += 1;
  } else if (processingResult === "duplicate") {
    result.duplicates += 1;
  } else {
    result.processed += 1;
  }
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
): number {
  return value !== undefined && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}
