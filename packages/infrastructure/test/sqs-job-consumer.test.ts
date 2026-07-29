import type { JobEnvelope } from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  SqsJobConsumer,
  type SqsJobMessage,
  type SqsJobMessageClient,
} from "../src/aws/sqs-job-consumer.js";

class FakeJobMessageClient implements SqsJobMessageClient {
  readonly deleted: string[] = [];

  constructor(private readonly messages: SqsJobMessage[]) {}

  async delete(
    _queueUrl: string,
    receiptHandle: string,
  ): Promise<void> {
    this.deleted.push(receiptHandle);
  }

  async receive(): Promise<SqsJobMessage[]> {
    return this.messages;
  }
}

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

describe("SqsJobConsumer", () => {
  it("processes and deletes a valid job", async () => {
    const client = new FakeJobMessageClient([
      {
        body: JSON.stringify(job),
        receiptHandle: "receipt-1",
      },
    ]);
    const process = vi.fn(async () => undefined);
    const consumer = createConsumer(client, process);

    await expect(consumer.poll()).resolves.toEqual({
      failed: 0,
      processed: 1,
      received: 1,
    });
    expect(process).toHaveBeenCalledWith(job);
    expect(client.deleted).toEqual(["receipt-1"]);
  });

  it("leaves malformed and failed jobs retryable", async () => {
    const client = new FakeJobMessageClient([
      {
        body: JSON.stringify({
          ...job,
          occurredAt: "invalid",
        }),
        receiptHandle: "receipt-invalid",
      },
      {
        body: JSON.stringify(job),
        receiptHandle: "receipt-failed",
      },
    ]);
    const errors: unknown[] = [];
    const consumer = createConsumer(
      client,
      vi.fn(async () => {
        throw new Error("worker failed");
      }),
      (error) => errors.push(error),
    );

    await expect(consumer.poll()).resolves.toEqual({
      failed: 2,
      processed: 0,
      received: 2,
    });
    expect(errors).toHaveLength(2);
    expect(client.deleted).toEqual([]);
  });
});

function createConsumer(
  client: SqsJobMessageClient,
  process: (job: JobEnvelope) => Promise<void>,
  onError?: (error: unknown) => void,
): SqsJobConsumer {
  return new SqsJobConsumer(
    "https://sqs.ap-northeast-2.amazonaws.com/123456789012/jobs",
    { process },
    {
      client,
      ...(onError ? { onError } : {}),
    },
  );
}
