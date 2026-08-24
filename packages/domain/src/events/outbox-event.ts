import type { Clock, IdGenerator } from "../model/work.js";

export type OutboxAggregateType =
  | "audit_export"
  | "case"
  | "case_capture"
  | "case_evidence_attachment"
  | "case_response"
  | "case_response_delivery"
  | "detection"
  | "evidence_package"
  | "license"
  | "license_document"
  | "license_template"
  | "notification"
  | "subscription"
  | "vault_file"
  | "work"
  | "workspace_deletion"
  | "workspace_data_export"
  | "workspace_email_invitation"
  | "workspace_retention_policy"
  | "workspace_support_access";

export type OutboxEventType =
  | "audit.export.created"
  | "case.evidence.attachment.available"
  | "case.evidence.attachment.created"
  | "case.evidence.attachment.quarantined"
  | "case.evidence.attachment.rejected"
  | "case.evidence.attachment.verified"
  | "case.capture.completed"
  | "case.capture.downloaded"
  | "case.capture.artifact.downloaded"
  | "case.capture.failed"
  | "case.capture.requested"
  | "case.created"
  | "case.details.updated"
  | "case.status.changed"
  | "case.response.approved"
  | "case.response.created"
  | "case.response.revised"
  | "case.response.delivery.bounced"
  | "case.response.delivery.delivered"
  | "case.response.delivery.failed"
  | "case.response.delivery.requested"
  | "case.response.delivery.submitted"
  | "case.response.inbound.recorded"
  | "detection.created"
  | "detection.reviewed"
  | "detection.seen"
  | "evidence.package.created"
  | "evidence.package.downloaded"
  | "license.created"
  | "license.renewal.created"
  | "license.acceptance.session.created"
  | "license.acceptance.session.cancelled"
  | "license.acceptance.session.expired"
  | "license.acceptance.completed"
  | "license.signature.completed"
  | "license.signature.artifact.downloaded"
  | "license.signature.envelope.created"
  | "license.signature.envelope.status.changed"
  | "license.status.changed"
  | "license.document.created"
  | "license.document.downloaded"
  | "license.template.created"
  | "license.template.revised"
  | "notification.created"
  | "notification.delivery.failed"
  | "notification.delivery.sent"
  | "notification.read"
  | "subscription.changed"
  | "vault.file.quarantined"
  | "vault.file.available"
  | "vault.file.rejected"
  | "vault.file.validated"
  | "vault.file.verified"
  | "vault.file.visibility.changed"
  | "work.activated"
  | "work.archived"
  | "work.created"
  | "work.metadata.revised"
  | "work.monitoring.configured"
  | "workspace.deletion.cancelled"
  | "workspace.deletion.backup.verified"
  | "workspace.deletion.completed"
  | "workspace.deletion.failed"
  | "workspace.deletion.requested"
  | "workspace.deletion.started"
  | "workspace.retention.expiration.completed"
  | "workspace.retention.policy.approved"
  | "workspace.data.export.created"
  | "workspace.invitation.accepted"
  | "workspace.invitation.cancelled"
  | "workspace.invitation.created"
  | "workspace.invitation.delivery.failed"
  | "workspace.invitation.delivery.requested"
  | "workspace.invitation.delivery.sent"
  | "workspace.support.access.granted"
  | "workspace.support.access.revoked";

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
  "audit_export",
  "case",
  "case_capture",
  "case_evidence_attachment",
  "case_response",
  "case_response_delivery",
  "detection",
  "evidence_package",
  "license",
  "license_document",
  "license_template",
  "notification",
  "subscription",
  "vault_file",
  "work",
  "workspace_deletion",
  "workspace_data_export",
  "workspace_email_invitation",
  "workspace_retention_policy",
  "workspace_support_access",
]);

const OUTBOX_EVENT_TYPES: ReadonlySet<string> = new Set([
  "audit.export.created",
  "case.evidence.attachment.available",
  "case.evidence.attachment.created",
  "case.evidence.attachment.quarantined",
  "case.evidence.attachment.rejected",
  "case.evidence.attachment.verified",
  "case.capture.completed",
  "case.capture.downloaded",
  "case.capture.artifact.downloaded",
  "case.capture.failed",
  "case.capture.requested",
  "case.created",
  "case.details.updated",
  "case.status.changed",
  "case.response.approved",
  "case.response.created",
  "case.response.revised",
  "case.response.delivery.bounced",
  "case.response.delivery.delivered",
  "case.response.delivery.failed",
  "case.response.delivery.requested",
  "case.response.delivery.submitted",
  "case.response.inbound.recorded",
  "detection.created",
  "detection.reviewed",
  "detection.seen",
  "evidence.package.created",
  "evidence.package.downloaded",
  "license.created",
  "license.renewal.created",
  "license.acceptance.session.created",
  "license.acceptance.session.cancelled",
  "license.acceptance.session.expired",
  "license.acceptance.completed",
  "license.signature.completed",
  "license.signature.artifact.downloaded",
  "license.signature.envelope.created",
  "license.signature.envelope.status.changed",
  "license.status.changed",
  "license.document.created",
  "license.document.downloaded",
  "license.template.created",
  "license.template.revised",
  "notification.created",
  "notification.delivery.failed",
  "notification.delivery.sent",
  "notification.read",
  "subscription.changed",
  "vault.file.quarantined",
  "vault.file.available",
  "vault.file.rejected",
  "vault.file.validated",
  "vault.file.verified",
  "vault.file.visibility.changed",
  "work.activated",
  "work.archived",
  "work.created",
  "work.metadata.revised",
  "work.monitoring.configured",
  "workspace.deletion.cancelled",
  "workspace.deletion.backup.verified",
  "workspace.deletion.completed",
  "workspace.deletion.failed",
  "workspace.deletion.requested",
  "workspace.deletion.started",
  "workspace.retention.expiration.completed",
  "workspace.retention.policy.approved",
  "workspace.data.export.created",
  "workspace.invitation.accepted",
  "workspace.invitation.cancelled",
  "workspace.invitation.created",
  "workspace.invitation.delivery.failed",
  "workspace.invitation.delivery.requested",
  "workspace.invitation.delivery.sent",
  "workspace.support.access.granted",
  "workspace.support.access.revoked",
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
