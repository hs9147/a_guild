import type {
  ClaimInboxEventInput,
  InboxClaimResult,
  InboxRepository,
  OutboxEvent,
} from "../src/index.js";
import { IdempotentEventConsumer } from "../src/index.js";
import { describe, expect, it, vi } from "vitest";

class FakeInboxRepository implements InboxRepository {
  readonly completed: string[] = [];
  readonly failures: string[] = [];

  constructor(private readonly claimResult: InboxClaimResult) {}

  async claim(
    _input: ClaimInboxEventInput,
  ): Promise<InboxClaimResult> {
    return this.claimResult;
  }

  async markCompleted(
    _consumerName: string,
    eventId: string,
    _workerId: string,
    _processedAt: string,
  ): Promise<boolean> {
    this.completed.push(eventId);
    return true;
  }

  async markFailed(
    _consumerName: string,
    eventId: string,
    _workerId: string,
    _error: string,
    _failedAt: string,
  ): Promise<boolean> {
    this.failures.push(eventId);
    return true;
  }
}

const event: OutboxEvent = {
  aggregateId: "work-1",
  aggregateType: "work",
  id: "event-1",
  occurredAt: "2026-07-26T00:00:00.000Z",
  payload: { status: "draft" },
  type: "work.created",
  version: 1,
  workspaceId: "workspace-1",
};

function createConsumer(
  repository: InboxRepository,
  handler: (event: OutboxEvent) => Promise<void>,
): IdempotentEventConsumer {
  return new IdempotentEventConsumer(
    repository,
    handler,
    {
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    },
    "consumer-1",
    "worker-1",
  );
}

describe("IdempotentEventConsumer", () => {
  it("runs and completes a newly claimed event", async () => {
    const repository = new FakeInboxRepository("claimed");
    const handler = vi.fn(async () => undefined);

    await expect(
      createConsumer(repository, handler).process(event),
    ).resolves.toBe("processed");
    expect(handler).toHaveBeenCalledOnce();
    expect(repository.completed).toEqual(["event-1"]);
  });

  it("skips completed and concurrently claimed events", async () => {
    const handler = vi.fn(async () => undefined);

    await expect(
      createConsumer(
        new FakeInboxRepository("already_processed"),
        handler,
      ).process(event),
    ).resolves.toBe("duplicate");
    await expect(
      createConsumer(
        new FakeInboxRepository("busy"),
        handler,
      ).process(event),
    ).resolves.toBe("busy");
    expect(handler).not.toHaveBeenCalled();
  });

  it("records handler failures and leaves the event retryable", async () => {
    const repository = new FakeInboxRepository("claimed");
    const failure = new Error("temporary handler failure");

    await expect(
      createConsumer(repository, async () => {
        throw failure;
      }).process(event),
    ).rejects.toBe(failure);
    expect(repository.completed).toEqual([]);
    expect(repository.failures).toEqual(["event-1"]);
  });
});
