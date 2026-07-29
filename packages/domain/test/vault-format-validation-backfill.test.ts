import type {
  FindVaultFormatValidationBackfillEventsInput,
  OutboxEvent,
  VaultFormatValidationBackfillRepository,
} from "../src/index.js";
import {
  VaultFormatValidationBackfill,
} from "../src/index.js";
import { describe, expect, it, vi } from "vitest";

class TestBackfillRepository
  implements VaultFormatValidationBackfillRepository
{
  input:
    | FindVaultFormatValidationBackfillEventsInput
    | undefined;

  constructor(private readonly events: readonly OutboxEvent[]) {}

  async findReady(
    input: FindVaultFormatValidationBackfillEventsInput,
  ): Promise<OutboxEvent[]> {
    this.input = input;
    return [...this.events];
  }
}

describe("VaultFormatValidationBackfill", () => {
  it("processes ready verified events and reports each outcome", async () => {
    const events = [
      verifiedEvent("processed"),
      verifiedEvent("busy"),
      verifiedEvent("duplicate"),
      verifiedEvent("failed"),
    ];
    const repository = new TestBackfillRepository(events);
    const onError = vi.fn();
    const backfill = new VaultFormatValidationBackfill(
      repository,
      {
        process: async (event) => {
          if (event.id === "failed") {
            throw new Error("temporary object-store error");
          }

          return event.id as "busy" | "duplicate" | "processed";
        },
      },
      {
        now: () => new Date("2026-07-28T01:00:00.000Z"),
      },
      "vault-consumer",
      {
        batchSize: 4,
        maxAttempts: 7,
        onError,
        retryDelayMs: 12_000,
      },
    );

    await expect(backfill.processBatch()).resolves.toEqual({
      busy: 1,
      candidates: 4,
      duplicates: 1,
      failed: 1,
      processed: 1,
    });
    expect(repository.input).toEqual({
      consumerName: "vault-consumer",
      eventType: "vault.file.verified",
      limit: 4,
      maxAttempts: 7,
      now: "2026-07-28T01:00:00.000Z",
      retryDelayMs: 12_000,
    });
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "temporary object-store error",
      }),
      "failed",
    );
  });

  it("uses bounded defaults for invalid options", async () => {
    const repository = new TestBackfillRepository([]);
    const backfill = new VaultFormatValidationBackfill(
      repository,
      {
        process: async () => "processed",
      },
      {
        now: () => new Date("2026-07-28T01:00:00.000Z"),
      },
      "vault-consumer",
      {
        batchSize: 0,
        eventType: "vault.file.validated",
        maxAttempts: 0,
        retryDelayMs: -1,
      },
    );

    await backfill.processBatch();

    expect(repository.input).toMatchObject({
      limit: 10,
      eventType: "vault.file.validated",
      maxAttempts: 5,
      retryDelayMs: 30_000,
    });
  });
});

function verifiedEvent(id: string): OutboxEvent {
  return {
    aggregateId: `file-${id}`,
    aggregateType: "vault_file",
    id,
    occurredAt: "2026-07-28T00:00:00.000Z",
    payload: {
      fileKind: "source",
      workId: "work-1",
    },
    type: "vault.file.verified",
    version: 1,
    workspaceId: "workspace-1",
  };
}
