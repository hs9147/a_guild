import { SendMessageCommand } from "@aws-sdk/client-sqs";
import type { OutboxEvent } from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import { SqsOutboxPublisher } from "../src/aws/sqs-outbox-publisher.js";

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

describe("SqsOutboxPublisher", () => {
  it("sends the versioned event and searchable attributes", async () => {
    const send = vi.fn(async () => ({ MessageId: "message-1" }));
    const publisher = new SqsOutboxPublisher(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/events",
      { client: { send } },
    );

    await publisher.publish(event);

    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command?.input).toMatchObject({
      MessageAttributes: {
        aggregateType: {
          DataType: "String",
          StringValue: "work",
        },
        eventId: {
          DataType: "String",
          StringValue: "event-1",
        },
        eventType: {
          DataType: "String",
          StringValue: "work.created",
        },
        eventVersion: {
          DataType: "Number",
          StringValue: "1",
        },
        workspaceId: {
          DataType: "String",
          StringValue: "workspace-1",
        },
      },
      MessageBody: JSON.stringify(event),
    });
    expect(command?.input.MessageDeduplicationId).toBeUndefined();
    expect(command?.input.MessageGroupId).toBeUndefined();
  });

  it("adds stable aggregate ordering and deduplication keys for FIFO queues", async () => {
    const send = vi.fn(async () => ({ MessageId: "message-1" }));
    const publisher = new SqsOutboxPublisher(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/events.fifo",
      { client: { send } },
    );

    await publisher.publish(event);
    await publisher.publish(event);

    const first = send.mock.calls[0]?.[0].input;
    const second = send.mock.calls[1]?.[0].input;

    expect(first.MessageDeduplicationId).toMatch(/^[a-f0-9]{64}$/);
    expect(first.MessageGroupId).toMatch(/^[a-f0-9]{64}$/);
    expect(second.MessageDeduplicationId).toBe(
      first.MessageDeduplicationId,
    );
    expect(second.MessageGroupId).toBe(first.MessageGroupId);
  });

  it("propagates SQS errors so the dispatcher can schedule a retry", async () => {
    const failure = new Error("SQS unavailable");
    const publisher = new SqsOutboxPublisher(
      "http://localhost:4566/000000000000/events",
      {
        client: {
          send: vi.fn(async () => {
            throw failure;
          }),
        },
      },
    );

    await expect(publisher.publish(event)).rejects.toBe(failure);
  });

  it("rejects invalid queue configuration at startup", () => {
    expect(() => new SqsOutboxPublisher("not-a-url")).toThrow(
      "SQS queue URL",
    );
  });
});
