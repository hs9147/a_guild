import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type { JobEnvelope } from "@artist-guild/contracts";

import { validateSqsQueueUrl } from "./sqs-queue-url.js";

export interface JobProcessor {
  process(job: JobEnvelope): Promise<void>;
}

export interface SqsJobMessage {
  body?: string;
  messageId?: string;
  receiptHandle?: string;
}

export interface SqsJobMessageClient {
  delete(queueUrl: string, receiptHandle: string): Promise<void>;
  destroy?(): void;
  receive(
    queueUrl: string,
    maxMessages: number,
    waitTimeSeconds: number,
  ): Promise<SqsJobMessage[]>;
}

export interface SqsJobConsumerOptions {
  client?: SqsJobMessageClient;
  endpoint?: string;
  maxMessages?: number;
  onError?: (error: unknown, message: SqsJobMessage) => void;
  region?: string;
  waitTimeSeconds?: number;
}

export interface SqsJobPollResult {
  failed: number;
  processed: number;
  received: number;
}

export class SqsJobConsumer {
  private readonly client: SqsJobMessageClient;
  private readonly maxMessages: number;
  private readonly onError:
    | SqsJobConsumerOptions["onError"]
    | undefined;
  private readonly queueUrl: string;
  private readonly waitTimeSeconds: number;

  constructor(
    queueUrl: string,
    private readonly processor: JobProcessor,
    options: SqsJobConsumerOptions = {},
  ) {
    this.queueUrl = validateSqsQueueUrl(queueUrl);
    this.client =
      options.client ??
      new AwsSqsJobMessageClient({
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

  async poll(): Promise<SqsJobPollResult> {
    const messages = await this.client.receive(
      this.queueUrl,
      this.maxMessages,
      this.waitTimeSeconds,
    );
    const result: SqsJobPollResult = {
      failed: 0,
      processed: 0,
      received: messages.length,
    };

    for (const message of messages) {
      try {
        if (!message.body || !message.receiptHandle) {
          throw new Error(
            "SQS 작업 본문 또는 receipt handle이 없습니다.",
          );
        }

        const job = parseJobEnvelope(JSON.parse(message.body));

        await this.processor.process(job);
        await this.client.delete(
          this.queueUrl,
          message.receiptHandle,
        );
        result.processed += 1;
      } catch (error) {
        result.failed += 1;
        this.onError?.(error, message);
      }
    }

    return result;
  }
}

interface AwsSqsJobMessageClientOptions {
  endpoint?: string;
  region?: string;
}

class AwsSqsJobMessageClient implements SqsJobMessageClient {
  private readonly client: SQSClient;

  constructor(options: AwsSqsJobMessageClientOptions) {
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
  ): Promise<SqsJobMessage[]> {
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

function parseJobEnvelope(value: unknown): JobEnvelope {
  if (
    !isRecord(value) ||
    !requiredString(value.id) ||
    !requiredString(value.occurredAt) ||
    !requiredString(value.traceId) ||
    !requiredString(value.type) ||
    value.version !== 1 ||
    !requiredString(value.workspaceId) ||
    !isRecord(value.payload)
  ) {
    throw new Error("SQS 작업 envelope이 올바르지 않습니다.");
  }

  if (!Number.isFinite(new Date(value.occurredAt).getTime())) {
    throw new Error("SQS 작업 발생 시간이 올바르지 않습니다.");
  }

  return {
    id: value.id.trim(),
    occurredAt: new Date(value.occurredAt).toISOString(),
    payload: structuredClone(value.payload),
    traceId: value.traceId.trim(),
    type: value.type.trim(),
    version: 1,
    workspaceId: value.workspaceId.trim(),
  };
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function requiredString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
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
