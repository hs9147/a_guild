import type { OutboxEvent } from "../events/outbox-event.js";

export interface FindVaultFormatValidationBackfillEventsInput {
  consumerName: string;
  limit: number;
  maxAttempts: number;
  now: string;
  retryDelayMs: number;
}

export interface VaultFormatValidationBackfillRepository {
  findReady(
    input: FindVaultFormatValidationBackfillEventsInput,
  ): Promise<OutboxEvent[]>;
}
