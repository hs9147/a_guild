import { SqsDlqRedriveManager } from "./sqs-dlq-redrive-manager.js";

const action = process.argv[2];
if (action !== "start" && action !== "status" && action !== "cancel") {
  throw new Error("사용법: pnpm dlq:redrive <start|status|cancel>");
}
const manager = new SqsDlqRedriveManager({
  ...(process.env.AWS_REGION ? { region: process.env.AWS_REGION } : {}),
  ...(process.env.DLQ_SQS_ENDPOINT
    ? { endpoint: process.env.DLQ_SQS_ENDPOINT }
    : {}),
});

let result: unknown;
if (action === "start") {
  if (process.env.DLQ_REDRIVE_CONFIRM !== "REDRIVE") {
    throw new Error("redrive 시작에는 DLQ_REDRIVE_CONFIRM=REDRIVE가 필요합니다.");
  }
  result = await manager.start({
    dlqArn: required("DLQ_SOURCE_ARN"),
    ...(process.env.DLQ_DESTINATION_ARN?.trim()
      ? { destinationArn: process.env.DLQ_DESTINATION_ARN }
      : {}),
    maxMessagesPerSecond: positiveInteger(
      process.env.DLQ_REDRIVE_MAX_MESSAGES_PER_SECOND,
      10,
    ),
  });
} else if (action === "status") {
  result = await manager.status(required("DLQ_SOURCE_ARN"));
} else {
  if (process.env.DLQ_REDRIVE_CONFIRM !== "CANCEL") {
    throw new Error("redrive 취소에는 DLQ_REDRIVE_CONFIRM=CANCEL이 필요합니다.");
  }
  result = await manager.cancel(required("DLQ_REDRIVE_TASK_HANDLE"));
}

process.stdout.write(`${JSON.stringify({
  action,
  event: "sqs_dlq_redrive",
  result,
})}\n`);

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} 환경 변수가 필요합니다.`);
  return value;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  if (!/^\d+$/u.test(value)) throw new Error("redrive rate가 올바르지 않습니다.");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error("redrive rate가 올바르지 않습니다.");
  }
  return parsed;
}
