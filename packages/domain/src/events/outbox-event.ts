import type { Clock, IdGenerator } from "../model/work.js";

export type OutboxAggregateType =
  | "case"
  | "detection"
  | "vault_file"
  | "work";

export type OutboxEventType =
  | "case.created"
  | "case.status.changed"
  | "detection.created"
  | "detection.reviewed"
  | "detection.seen"
  | "vault.file.quarantined"
  | "vault.file.available"
  | "vault.file.rejected"
  | "vault.file.validated"
  | "vault.file.verified"
  | "work.activated"
  | "work.archived"
  | "work.created";

export interface OutboxEvent {
  aggregateId: string;
  aggregateType: OutboxAggregateType;
  id: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  type: OutboxEventType;
  version: 1;
  workspaceId: string;
}

export interface CreateOutboxEventInput {
  aggregateId: string;
  aggregateType: OutboxAggregateType;
  occurredAt?: string;
  payload?: Record<string, unknown>;
  type: OutboxEventType;
  workspaceId: string;
}

export interface OutboxEventDependencies {
  clock: Clock;
  ids: IdGenerator;
}

export function createOutboxEvent(
  input: CreateOutboxEventInput,
  dependencies: OutboxEventDependencies,
): OutboxEvent {
  return {
    aggregateId: input.aggregateId,
    aggregateType: input.aggregateType,
    id: dependencies.ids.next(),
    occurredAt:
      input.occurredAt ?? dependencies.clock.now().toISOString(),
    payload: structuredClone(input.payload ?? {}),
    type: input.type,
    version: 1,
    workspaceId: input.workspaceId,
  };
}

export function parseOutboxEvent(value: unknown): OutboxEvent {
  if (!isRecord(value)) {
    throw new Error("이벤트 메시지는 JSON 객체여야 합니다.");
  }

  const aggregateType = requiredString(value, "aggregateType");
  const type = requiredString(value, "type");
  const occurredAt = requiredString(value, "occurredAt");

  if (!OUTBOX_AGGREGATE_TYPES.has(aggregateType)) {
    throw new Error("지원하지 않는 aggregateType입니다.");
  }

  if (!OUTBOX_EVENT_TYPES.has(type)) {
    throw new Error("지원하지 않는 이벤트 유형입니다.");
  }

  if (value.version !== 1) {
    throw new Error("지원하지 않는 이벤트 버전입니다.");
  }

  if (!isRecord(value.payload)) {
    throw new Error("이벤트 payload는 JSON 객체여야 합니다.");
  }

  if (Number.isNaN(new Date(occurredAt).getTime())) {
    throw new Error("이벤트 발생 시각이 올바르지 않습니다.");
  }

  return {
    aggregateId: requiredString(value, "aggregateId"),
    aggregateType: aggregateType as OutboxAggregateType,
    id: requiredString(value, "id"),
    occurredAt: new Date(occurredAt).toISOString(),
    payload: structuredClone(value.payload),
    type: type as OutboxEventType,
    version: 1,
    workspaceId: requiredString(value, "workspaceId"),
  };
}

const OUTBOX_AGGREGATE_TYPES: ReadonlySet<string> = new Set([
  "case",
  "detection",
  "vault_file",
  "work",
]);

const OUTBOX_EVENT_TYPES: ReadonlySet<string> = new Set([
  "case.created",
  "case.status.changed",
  "detection.created",
  "detection.reviewed",
  "detection.seen",
  "vault.file.quarantined",
  "vault.file.available",
  "vault.file.rejected",
  "vault.file.validated",
  "vault.file.verified",
  "work.activated",
  "work.archived",
  "work.created",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function requiredString(
  value: Record<string, unknown>,
  key: string,
): string {
  const candidate = value[key];

  if (typeof candidate !== "string" || candidate.trim().length === 0) {
    throw new Error(`이벤트 ${key} 값이 필요합니다.`);
  }

  return candidate;
}
