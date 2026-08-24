import {
  CancelMessageMoveTaskCommand,
  ListMessageMoveTasksCommand,
  SQSClient,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";

export interface SqsDlqRedriveManagerOptions {
  client?: SQSClient;
  endpoint?: string;
  region?: string;
}

export class SqsDlqRedriveManager {
  private readonly client: SQSClient;

  constructor(options: SqsDlqRedriveManagerOptions = {}) {
    this.client = options.client ?? new SQSClient({
      ...(options.endpoint ? { endpoint: options.endpoint } : {}),
      ...(options.region ? { region: options.region } : {}),
    });
  }

  async start(input: {
    destinationArn?: string;
    dlqArn: string;
    maxMessagesPerSecond?: number;
  }): Promise<{ taskHandle: string }> {
    const dlqArn = arn(input.dlqArn, "DLQ ARN");
    const destinationArn = input.destinationArn
      ? arn(input.destinationArn, "redrive destination ARN")
      : undefined;
    const maxMessagesPerSecond = input.maxMessagesPerSecond ?? 10;
    if (
      !Number.isSafeInteger(maxMessagesPerSecond) ||
      maxMessagesPerSecond < 1 ||
      maxMessagesPerSecond > 500
    ) {
      throw new Error("redrive rate는 초당 1~500개여야 합니다.");
    }
    const response = await this.client.send(new StartMessageMoveTaskCommand({
      SourceArn: dlqArn,
      MaxNumberOfMessagesPerSecond: maxMessagesPerSecond,
      ...(destinationArn ? { DestinationArn: destinationArn } : {}),
    }));
    if (!response.TaskHandle?.trim()) {
      throw new Error("SQS redrive task handle을 받지 못했습니다.");
    }
    return { taskHandle: response.TaskHandle };
  }

  async status(dlqArn: string) {
    const response = await this.client.send(new ListMessageMoveTasksCommand({
      SourceArn: arn(dlqArn, "DLQ ARN"),
      MaxResults: 10,
    }));
    return (response.Results ?? []).map((result) => ({
      approximateNumberOfMessagesMoved:
        result.ApproximateNumberOfMessagesMoved ?? 0,
      approximateNumberOfMessagesToMove:
        result.ApproximateNumberOfMessagesToMove ?? 0,
      ...(result.DestinationArn ? { destinationArn: result.DestinationArn } : {}),
      ...(result.FailureReason ? { failureReason: result.FailureReason } : {}),
      ...(result.MaxNumberOfMessagesPerSecond
        ? { maxMessagesPerSecond: result.MaxNumberOfMessagesPerSecond }
        : {}),
      ...(result.SourceArn ? { sourceArn: result.SourceArn } : {}),
      ...(result.StartedTimestamp !== undefined
        ? { startedAt: new Date(result.StartedTimestamp).toISOString() }
        : {}),
      status: result.Status ?? "UNKNOWN",
      taskHandle: result.TaskHandle ?? "",
    }));
  }

  async cancel(taskHandle: string): Promise<{
    approximateNumberOfMessagesMoved: number;
  }> {
    const normalized = required(taskHandle, "redrive task handle", 2_048);
    const response = await this.client.send(new CancelMessageMoveTaskCommand({
      TaskHandle: normalized,
    }));
    return {
      approximateNumberOfMessagesMoved:
        response.ApproximateNumberOfMessagesMoved ?? 0,
    };
  }
}

function arn(value: string, label: string): string {
  const normalized = required(value, label, 2_048);
  if (!/^arn:[a-z0-9-]+:sqs:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,80}$/u.test(normalized)) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
}

function required(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
}
