import { SendMessageCommand } from "@aws-sdk/client-sqs";
import type { JobEnvelope } from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  SqsJobQueue,
  type SqsJobQueueOptions,
} from "../src/aws/sqs-job-queue.js";

const job: JobEnvelope = {
  id: "job-1",
  occurredAt: "2026-07-29T00:00:00.000Z",
  payload: {
    trigger: "scheduled",
    workId: "work-1",
  },
  traceId: "trace-1",
  type: "monitor.work.requested",
  version: 1,
  workspaceId: "workspace-1",
};

describe("SqsJobQueue", () => {
  it("publishes versioned jobs with searchable attributes", async () => {
    const send = vi.fn(async () => ({ MessageId: "message-1" }));
    const queue = createQueue(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/jobs",
      { send },
    );

    await queue.publish(job);

    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command?.input).toMatchObject({
      MessageAttributes: {
        jobId: {
          DataType: "String",
          StringValue: "job-1",
        },
        jobType: {
          DataType: "String",
          StringValue: "monitor.work.requested",
        },
        jobVersion: {
          DataType: "Number",
          StringValue: "1",
        },
        workspaceId: {
          DataType: "String",
          StringValue: "workspace-1",
        },
      },
      MessageBody: JSON.stringify(job),
    });
    expect(command?.input.MessageGroupId).toBeUndefined();
  });

  it("adds stable deduplication and ordering keys for FIFO queues", async () => {
    const send = vi.fn(async () => ({ MessageId: "message-1" }));
    const queue = createQueue(
      "https://sqs.ap-northeast-2.amazonaws.com/123456789012/jobs.fifo",
      { send },
    );

    await queue.publish(job);
    await queue.publish(job);

    const first = send.mock.calls[0]?.[0].input;
    const second = send.mock.calls[1]?.[0].input;

    expect(first.MessageDeduplicationId).toMatch(/^[a-f0-9]{64}$/u);
    expect(first.MessageGroupId).toMatch(/^[a-f0-9]{64}$/u);
    expect(second.MessageDeduplicationId).toBe(
      first.MessageDeduplicationId,
    );
    expect(second.MessageGroupId).toBe(first.MessageGroupId);
  });
});

function createQueue(
  queueUrl: string,
  client: NonNullable<SqsJobQueueOptions["client"]>,
): SqsJobQueue {
  return new SqsJobQueue(queueUrl, { client });
}
