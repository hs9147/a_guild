import {
  IdempotentEventConsumer,
  type ClaimInboxEventInput,
  type InboxClaimResult,
  type InboxRepository,
  type OutboxEvent,
} from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import {
  SqsOutboxConsumer,
  type SqsMessageClient,
  type SqsReceivedMessage,
} from "../src/aws/sqs-outbox-consumer.js";

class FakeInboxRepository implements InboxRepository {
  constructor(private readonly result: InboxClaimResult) {}

  async claim(
    _input: ClaimInboxEventInput,
  ): Promise<InboxClaimResult> {
    return this.result;
  }

  async markCompleted(): Promise<boolean> {
    return true;
  }

  async markFailed(): Promise<boolean> {
    return true;
  }
}

class FakeSqsMessageClient implements SqsMessageClient {
  readonly deleted: string[] = [];

  constructor(readonly messages: SqsReceivedMessage[]) {}

  async delete(
    _queueUrl: string,
    receiptHandle: string,
  ): Promise<void> {
    this.deleted.push(receiptHandle);
  }

  async receive(): Promise<SqsReceivedMessage[]> {
    return this.messages;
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

function createProcessor(
  claimResult: InboxClaimResult,
  handler: (event: OutboxEvent) => Promise<void>,
): IdempotentEventConsumer {
  return new IdempotentEventConsumer(
    new FakeInboxRepository(claimResult),
    handler,
    {
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    },
    "consumer-1",
    "worker-1",
  );
}

describe("SqsOutboxConsumer", () => {
  it("processes and deletes a valid message", async () => {
    const client = new FakeSqsMessageClient([
      {
        body: JSON.stringify(event),
        messageId: "message-1",
        receiptHandle: "receipt-1",
      },
    ]);
    const handler = vi.fn(async () => undefined);
    const consumer = new SqsOutboxConsumer(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/events",
      createProcessor("claimed", handler),
      { client },
    );

    await expect(consumer.poll()).resolves.toEqual({
      busy: 0,
      duplicates: 0,
      failed: 0,
      processed: 1,
      received: 1,
    });
    expect(handler).toHaveBeenCalledOnce();
    expect(client.deleted).toEqual(["receipt-1"]);
  });

  it("deletes completed duplicates without running the handler", async () => {
    const client = new FakeSqsMessageClient([
      {
        body: JSON.stringify(event),
        receiptHandle: "receipt-duplicate",
      },
    ]);
    const handler = vi.fn(async () => undefined);
    const consumer = new SqsOutboxConsumer(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/events",
      createProcessor("already_processed", handler),
      { client },
    );

    await expect(consumer.poll()).resolves.toMatchObject({
      duplicates: 1,
      failed: 0,
    });
    expect(handler).not.toHaveBeenCalled();
    expect(client.deleted).toEqual(["receipt-duplicate"]);
  });

  it("leaves concurrently processed messages on the queue", async () => {
    const client = new FakeSqsMessageClient([
      {
        body: JSON.stringify(event),
        receiptHandle: "receipt-busy",
      },
    ]);
    const consumer = new SqsOutboxConsumer(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/events",
      createProcessor("busy", async () => undefined),
      { client },
    );

    await expect(consumer.poll()).resolves.toMatchObject({
      busy: 1,
      failed: 0,
    });
    expect(client.deleted).toEqual([]);
  });

  it("keeps invalid and failed messages retryable", async () => {
    const client = new FakeSqsMessageClient([
      {
        body: "{invalid",
        receiptHandle: "receipt-invalid",
      },
      {
        body: JSON.stringify(event),
        receiptHandle: "receipt-failed",
      },
    ]);
    const errors: unknown[] = [];
    const consumer = new SqsOutboxConsumer(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/events",
      createProcessor("claimed", async () => {
        throw new Error("handler failed");
      }),
      {
        client,
        onError: (error) => {
          errors.push(error);
        },
      },
    );

    await expect(consumer.poll()).resolves.toMatchObject({
      failed: 2,
      received: 2,
    });
    expect(errors).toHaveLength(2);
    expect(client.deleted).toEqual([]);
  });
});
