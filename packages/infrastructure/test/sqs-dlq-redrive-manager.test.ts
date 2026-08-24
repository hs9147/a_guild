import {
  CancelMessageMoveTaskCommand,
  ListMessageMoveTasksCommand,
  SQSClient,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";
import { describe, expect, it } from "vitest";

import { SqsDlqRedriveManager } from "../src/index.js";

const dlqArn = "arn:aws:sqs:ap-northeast-2:123456789012:artist-guild-dlq";

describe("SqsDlqRedriveManager", () => {
  it("starts a bounded native SQS message move task", async () => {
    let command: StartMessageMoveTaskCommand | undefined;
    const client = {
      async send(candidate: StartMessageMoveTaskCommand) {
        command = candidate;
        return { TaskHandle: "task-handle-1" };
      },
    } as unknown as SQSClient;
    const manager = new SqsDlqRedriveManager({ client });

    await expect(manager.start({
      dlqArn,
      maxMessagesPerSecond: 25,
    })).resolves.toEqual({ taskHandle: "task-handle-1" });
    expect(command).toBeInstanceOf(StartMessageMoveTaskCommand);
    expect(command?.input).toEqual({
      MaxNumberOfMessagesPerSecond: 25,
      SourceArn: dlqArn,
    });
  });

  it("lists task status and cancels only by explicit task handle", async () => {
    const commands: unknown[] = [];
    const client = {
      async send(command: unknown) {
        commands.push(command);
        if (command instanceof ListMessageMoveTasksCommand) {
          return {
            Results: [{
              ApproximateNumberOfMessagesMoved: 5,
              ApproximateNumberOfMessagesToMove: 10,
              DestinationArn: "arn:aws:sqs:ap-northeast-2:123456789012:artist-guild-main",
              MaxNumberOfMessagesPerSecond: 25,
              SourceArn: dlqArn,
              StartedTimestamp: Date.parse("2026-08-13T00:00:00.000Z"),
              Status: "RUNNING",
              TaskHandle: "task-handle-1",
            }],
          };
        }
        return { ApproximateNumberOfMessagesMoved: 6 };
      },
    } as unknown as SQSClient;
    const manager = new SqsDlqRedriveManager({ client });

    await expect(manager.status(dlqArn)).resolves.toEqual([{
      approximateNumberOfMessagesMoved: 5,
      approximateNumberOfMessagesToMove: 10,
      destinationArn: "arn:aws:sqs:ap-northeast-2:123456789012:artist-guild-main",
      maxMessagesPerSecond: 25,
      sourceArn: dlqArn,
      startedAt: "2026-08-13T00:00:00.000Z",
      status: "RUNNING",
      taskHandle: "task-handle-1",
    }]);
    await expect(manager.cancel("task-handle-1")).resolves.toEqual({
      approximateNumberOfMessagesMoved: 6,
    });
    expect(commands[0]).toBeInstanceOf(ListMessageMoveTasksCommand);
    expect(commands[1]).toBeInstanceOf(CancelMessageMoveTaskCommand);
  });

  it("rejects unsafe rates and malformed queue ARNs", async () => {
    const manager = new SqsDlqRedriveManager({
      client: {} as SQSClient,
    });
    await expect(manager.start({
      dlqArn,
      maxMessagesPerSecond: 501,
    })).rejects.toThrow(/1~500/u);
    await expect(manager.status("not-an-arn")).rejects.toThrow(/올바르지/u);
  });
});
