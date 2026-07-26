import type {
  ClaimedOutboxEvent,
  ClaimOutboxEventsInput,
  OutboxEvent,
  OutboxPublisher,
  OutboxRepository,
} from "../src/index.js";
import { OutboxDispatcher } from "../src/index.js";
import { describe, expect, it } from "vitest";

class FakeOutboxRepository implements OutboxRepository {
  readonly failures: Array<{
    availableAt: string;
    error: string;
    eventId: string;
  }> = [];
  readonly published: string[] = [];

  constructor(private readonly events: ClaimedOutboxEvent[]) {}

  async claim(
    _input: ClaimOutboxEventsInput,
  ): Promise<ClaimedOutboxEvent[]> {
    return this.events;
  }

  async markFailed(
    eventId: string,
    _workerId: string,
    error: string,
    availableAt: string,
  ): Promise<boolean> {
    this.failures.push({ availableAt, error, eventId });
    return true;
  }

  async markPublished(
    eventId: string,
    _workerId: string,
    _publishedAt: string,
  ): Promise<boolean> {
    this.published.push(eventId);
    return true;
  }
}

class SelectivePublisher implements OutboxPublisher {
  constructor(private readonly failingEventId: string) {}

  async publish(event: OutboxEvent): Promise<void> {
    if (event.id === this.failingEventId) {
      throw new Error("temporary queue failure");
    }
  }
}

const baseEvent = {
  aggregateId: "work-1",
  aggregateType: "work",
  occurredAt: "2026-07-26T00:00:00.000Z",
  payload: { status: "draft" },
  type: "work.created",
  version: 1,
  workspaceId: "workspace-1",
} as const;

describe("OutboxDispatcher", () => {
  it("publishes claimed events and schedules failed events with backoff", async () => {
    const repository = new FakeOutboxRepository([
      { ...baseEvent, attempts: 1, id: "event-success" },
      { ...baseEvent, attempts: 2, id: "event-failure" },
    ]);
    const dispatcher = new OutboxDispatcher(
      repository,
      new SelectivePublisher("event-failure"),
      {
        now: () => new Date("2026-07-26T00:00:00.000Z"),
      },
      "worker-1",
      {
        retryBaseDelayMs: 1_000,
      },
    );

    await expect(dispatcher.dispatchBatch()).resolves.toEqual({
      claimed: 2,
      failed: 1,
      published: 1,
    });
    expect(repository.published).toEqual(["event-success"]);
    expect(repository.failures).toEqual([
      {
        availableAt: "2026-07-26T00:00:02.000Z",
        error: "temporary queue failure",
        eventId: "event-failure",
      },
    ]);
  });
});
