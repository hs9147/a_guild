import { createHash } from "node:crypto";

import {
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type {
  OutboxEvent,
  OutboxPublisher,
} from "@artist-guild/domain";

import { validateSqsQueueUrl } from "./sqs-queue-url.js";

interface SqsClientLike {
  send(command: SendMessageCommand): Promise<unknown>;
}

export interface SqsOutboxPublisherOptions {
  client?: SqsClientLike;
  endpoint?: string;
  region?: string;
}

export class SqsOutboxPublisher implements OutboxPublisher {
  private readonly client: SqsClientLike;
  private readonly fifo: boolean;
  private readonly queueUrl: string;

  constructor(
    queueUrl: string,
    options: SqsOutboxPublisherOptions = {},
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

  async publish(event: OutboxEvent): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        MessageAttributes: {
          aggregateType: stringAttribute(event.aggregateType),
          eventId: stringAttribute(event.id),
          eventType: stringAttribute(event.type),
          eventVersion: {
            DataType: "Number",
            StringValue: String(event.version),
          },
          workspaceId: stringAttribute(event.workspaceId),
        },
        MessageBody: JSON.stringify(event),
        QueueUrl: this.queueUrl,
        ...(this.fifo
          ? {
              MessageDeduplicationId: stableKey(event.id),
              MessageGroupId: stableKey(
                [
                  event.workspaceId,
                  event.aggregateType,
                  event.aggregateId,
                ].join(":"),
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
