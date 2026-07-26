import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import {
  parseOutboxEvent,
  type IdempotentEventConsumer,
} from "@artist-guild/domain";

import { validateSqsQueueUrl } from "./sqs-queue-url.js";

export interface SqsReceivedMessage {
  body?: string;
  messageId?: string;
  receiptHandle?: string;
}

export interface SqsMessageClient {
  delete(queueUrl: string, receiptHandle: string): Promise<void>;
  destroy?(): void;
  receive(
    queueUrl: string,
    maxMessages: number,
    waitTimeSeconds: number,
  ): Promise<SqsReceivedMessage[]>;
}

export interface SqsOutboxConsumerOptions {
  client?: SqsMessageClient;
  endpoint?: string;
  maxMessages?: number;
  onError?: (
    error: unknown,
    message: SqsReceivedMessage,
  ) => void;
  region?: string;
  waitTimeSeconds?: number;
}

export interface SqsPollResult {
  busy: number;
  duplicates: number;
  failed: number;
  processed: number;
  received: number;
}

export class SqsOutboxConsumer {
  private readonly client: SqsMessageClient;
  private readonly maxMessages: number;
  private readonly onError:
    | SqsOutboxConsumerOptions["onError"]
    | undefined;
  private readonly queueUrl: string;
  private readonly waitTimeSeconds: number;

  constructor(
    queueUrl: string,
    private readonly processor: IdempotentEventConsumer,
    options: SqsOutboxConsumerOptions = {},
  ) {
    this.queueUrl = validateSqsQueueUrl(queueUrl);
    this.client =
      options.client ??
      new AwsSqsMessageClient({
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...(options.region ? { region: options.region } : {}),
      });
    this.maxMessages = integerInRange(
      options.maxMessages,
      10,
      1,
      10,
    );
    this.onError = options.onError;
    this.waitTimeSeconds = integerInRange(
      options.waitTimeSeconds,
      20,
      0,
      20,
    );
  }

  close(): void {
    this.client.destroy?.();
  }

  async poll(): Promise<SqsPollResult> {
    const messages = await this.client.receive(
      this.queueUrl,
      this.maxMessages,
      this.waitTimeSeconds,
    );
    const result: SqsPollResult = {
      busy: 0,
      duplicates: 0,
      failed: 0,
      processed: 0,
      received: messages.length,
    };

    for (const message of messages) {
      await this.processMessage(message, result);
    }

    return result;
  }

  private async processMessage(
    message: SqsReceivedMessage,
    result: SqsPollResult,
  ): Promise<void> {
    try {
      if (!message.body || !message.receiptHandle) {
        throw new Error("SQS 메시지 본문 또는 receipt handle이 없습니다.");
      }

      const event = parseOutboxEvent(JSON.parse(message.body));
      const processingResult = await this.processor.process(event);

      if (processingResult === "busy") {
        result.busy += 1;
        return;
      }

      await this.client.delete(
        this.queueUrl,
        message.receiptHandle,
      );

      if (processingResult === "duplicate") {
        result.duplicates += 1;
      } else {
        result.processed += 1;
      }
    } catch (error) {
      result.failed += 1;
      this.onError?.(error, message);
    }
  }
}

interface AwsSqsMessageClientOptions {
  endpoint?: string;
  region?: string;
}

class AwsSqsMessageClient implements SqsMessageClient {
  private readonly client: SQSClient;

  constructor(options: AwsSqsMessageClientOptions) {
    this.client = new SQSClient(options);
  }

  async delete(
    queueUrl: string,
    receiptHandle: string,
  ): Promise<void> {
    await this.client.send(
      new DeleteMessageCommand({
        QueueUrl: queueUrl,
        ReceiptHandle: receiptHandle,
      }),
    );
  }

  destroy(): void {
    this.client.destroy();
  }

  async receive(
    queueUrl: string,
    maxMessages: number,
    waitTimeSeconds: number,
  ): Promise<SqsReceivedMessage[]> {
    const response = await this.client.send(
      new ReceiveMessageCommand({
        MaxNumberOfMessages: maxMessages,
        QueueUrl: queueUrl,
        WaitTimeSeconds: waitTimeSeconds,
      }),
    );

    return (response.Messages ?? []).map((message) => ({
      ...(message.Body ? { body: message.Body } : {}),
      ...(message.MessageId ? { messageId: message.MessageId } : {}),
      ...(message.ReceiptHandle
        ? { receiptHandle: message.ReceiptHandle }
        : {}),
    }));
  }
}

function integerInRange(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  return value !== undefined &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
    ? value
    : fallback;
}
