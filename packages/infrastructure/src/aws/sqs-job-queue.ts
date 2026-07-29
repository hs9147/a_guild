import { createHash } from "node:crypto";

import {
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type { JobEnvelope } from "@artist-guild/contracts";
import type { JobQueue } from "@artist-guild/domain";

import { validateSqsQueueUrl } from "./sqs-queue-url.js";

interface SqsClientLike {
  destroy?(): void;
  send(command: SendMessageCommand): Promise<unknown>;
}

export interface SqsJobQueueOptions {
  client?: SqsClientLike;
  endpoint?: string;
  region?: string;
}

export class SqsJobQueue implements JobQueue {
  private readonly client: SqsClientLike;
  private readonly fifo: boolean;
  private readonly queueUrl: string;

  constructor(
    queueUrl: string,
    options: SqsJobQueueOptions = {},
  ) {
    this.queueUrl = validateSqsQueueUrl(queueUrl);
    this.fifo = new URL(this.queueUrl).pathname.endsWith(".fifo");
    this.client =
      options.client ??
      new SQSClient({
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...(options.region ? { region: options.region } : {}),
      });
  }

  close(): void {
    this.client.destroy?.();
  }

  async publish(job: JobEnvelope): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        MessageAttributes: {
          jobId: stringAttribute(job.id),
          jobType: stringAttribute(job.type),
          jobVersion: {
            DataType: "Number",
            StringValue: String(job.version),
          },
          workspaceId: stringAttribute(job.workspaceId),
        },
        MessageBody: JSON.stringify(job),
        QueueUrl: this.queueUrl,
        ...(this.fifo
          ? {
              MessageDeduplicationId: stableKey(job.id),
              MessageGroupId: stableKey(
                `${job.workspaceId}:${job.type}`,
              ),
            }
          : {}),
      }),
    );
  }
}

function stableKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stringAttribute(value: string): {
  DataType: "String";
  StringValue: string;
} {
  return {
    DataType: "String",
    StringValue: value,
  };
}
