export function validateSqsQueueUrl(value: string): string {
  const queueUrl = value.trim();
  let parsed: URL;

  try {
    parsed = new URL(queueUrl);
  } catch {
    throw new Error("SQS queue URL이 올바른 URL이 아닙니다.");
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.pathname === "/"
  ) {
    throw new Error("SQS queue URL이 올바르지 않습니다.");
  }

  return queueUrl;
}
