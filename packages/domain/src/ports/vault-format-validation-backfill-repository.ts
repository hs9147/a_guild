import type {
  OutboxEvent,
  OutboxEventType,
} from "../events/outbox-event.js";

export interface FindVaultFormatValidationBackfillEventsInput {
  consumerName: string;
  eventType: Extract<
    OutboxEventType,
    "vault.file.validated" | "vault.file.verified"
  >;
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
