import type {
  CaseResponseDeliveryResponse,
  CaseResponseInboundResponse,
  CaseResponseInboundProviderProof,
  CaseResponseResponse,
  CreateCaseResponseInboundRequest,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainValidationError } from "../errors.js";

export type CaseResponseDeliverySnapshot = CaseResponseDeliveryResponse;

export class CaseResponseDelivery {
  private constructor(private readonly state: CaseResponseDeliverySnapshot) {}

  static create(
    id: string,
    idempotencyKey: string,
    provider: string,
    response: CaseResponseResponse,
    now: Date,
  ): CaseResponseDelivery {
    if (
      response.status !== "approved" ||
      response.approvedRevisionNumber !== response.currentRevisionNumber ||
      !response.approvedAt ||
      !response.approvedBySubject
    ) {
      throw new DomainConflictError(
        "현재 리비전이 명시적으로 승인된 대응 문서만 발송할 수 있습니다.",
      );
    }
    const revision = response.revisions.find(
      (item) => item.revisionNumber === response.approvedRevisionNumber,
    );
    if (!revision) {
      throw new DomainConflictError("승인된 대응 문서 리비전을 찾을 수 없습니다.");
    }
    const createdAt = now.toISOString();
    return new CaseResponseDelivery({
      approvedAt: response.approvedAt,
      approvedBySubject: response.approvedBySubject,
      approvedRevision: structuredClone(revision),
      approvedRevisionNumber: response.approvedRevisionNumber,
      attempts: 1,
      caseId: response.caseId,
      createdAt,
      id: required(id, "발송 식별자", 200),
      idempotencyKey: required(idempotencyKey, "멱등 키", 200),
      provider: required(provider, "발송 공급자", 100),
      responseId: response.id,
      responseType: response.responseType,
      status: "sending",
      updatedAt: createdAt,
      workspaceId: response.workspaceId,
    });
  }

  static restore(snapshot: CaseResponseDeliverySnapshot) {
    return new CaseResponseDelivery(structuredClone(snapshot));
  }

  retry(now: Date): void {
    if (this.state.status !== "failed") {
      throw new DomainConflictError("실패한 발송만 같은 멱등 키로 재시도할 수 있습니다.");
    }
    this.state.attempts += 1;
    this.state.status = "sending";
    this.state.updatedAt = now.toISOString();
    delete this.state.bouncedAt;
    delete this.state.deliveredAt;
    delete this.state.failureCode;
    delete this.state.failureMessage;
    delete this.state.providerMessageId;
    delete this.state.submittedAt;
  }

  submit(providerMessageId: string, submittedAt: string): void {
    if (this.state.status !== "sending") {
      throw new DomainConflictError("전송 중인 대응 문서만 제출 완료할 수 있습니다.");
    }
    const at = timestamp(submittedAt, "제출 시각");
    if (at < this.state.createdAt) {
      throw new DomainValidationError("제출 시각은 발송 생성 시각보다 빠를 수 없습니다.");
    }
    this.state.providerMessageId = required(
      providerMessageId,
      "공급자 메시지 식별자",
      500,
    );
    this.state.status = "submitted";
    this.state.submittedAt = at;
    this.state.updatedAt = at;
  }

  fail(code: string, message: string, at: Date): void {
    if (this.state.status === "delivered" || this.state.status === "bounced") {
      throw new DomainConflictError("종결된 발송 결과는 실패로 변경할 수 없습니다.");
    }
    this.state.failureCode = required(code, "실패 코드", 100);
    this.state.failureMessage = required(message, "실패 설명", 2_000);
    this.state.status = "failed";
    this.state.updatedAt = at.toISOString();
  }

  recordOutcome(
    status: "bounced" | "delivered" | "failed",
    occurredAt: string,
    reason?: string,
  ): void {
    if (this.state.status !== "submitted") {
      if (this.state.status === status) return;
      throw new DomainConflictError("제출된 발송만 전달 결과를 기록할 수 있습니다.");
    }
    const at = timestamp(occurredAt, "전달 결과 시각");
    if (!this.state.submittedAt || at < this.state.submittedAt) {
      throw new DomainValidationError("전달 결과 시각은 제출 시각보다 빠를 수 없습니다.");
    }
    if (status === "delivered") {
      this.state.deliveredAt = at;
    } else if (status === "bounced") {
      this.state.bouncedAt = at;
      if (reason?.trim()) this.state.failureMessage = required(reason, "반송 사유", 2_000);
    } else {
      this.state.failureCode = "provider_delivery_failed";
      this.state.failureMessage = required(reason ?? "공급자 전달 실패", "실패 설명", 2_000);
    }
    this.state.status = status;
    this.state.updatedAt = at;
  }

  snapshot() {
    return structuredClone(this.state);
  }
}

export function createInboundResponse(
  id: string,
  workspaceId: string,
  deliveryId: string,
  recordedBySubject: string,
  input: CreateCaseResponseInboundRequest,
  now: Date,
  source: {
    attachmentIds?: string[];
    providerProof?: CaseResponseInboundProviderProof;
    type: "provider_webhook" | "user_recorded";
  } = { type: "user_recorded" },
): CaseResponseInboundResponse {
  const createdAt = now.toISOString();
  const attachmentIds = [...new Set(source.attachmentIds ?? [])].map((id) =>
    required(id, "수신 첨부 식별자", 200),
  );
  if (attachmentIds.length !== (source.attachmentIds ?? []).length) {
    throw new DomainValidationError("수신 첨부 식별자는 중복될 수 없습니다.");
  }
  if (
    (source.type === "provider_webhook") !== Boolean(source.providerProof)
  ) {
    throw new DomainValidationError(
      "공급자 수신 응답에는 원본 이벤트 증명이 필요합니다.",
    );
  }
  const response: CaseResponseInboundResponse = {
    attachmentIds,
    body: required(input.body, "수신 응답 본문", 20_000),
    channel: responseChannel(input.channel),
    createdAt,
    deliveryId: required(deliveryId, "발송 식별자", 200),
    id: required(id, "수신 응답 식별자", 200),
    idempotencyKey: required(input.idempotencyKey, "수신 멱등 키", 200),
    receivedAt: input.receivedAt
      ? timestamp(input.receivedAt, "수신 시각")
      : createdAt,
    recordedBySubject: required(recordedBySubject, "기록 주체", 500),
    senderAddress: required(input.senderAddress, "발신 주소", 500),
    source: source.type,
    workspaceId: required(workspaceId, "작업공간 식별자", 200),
  };
  if (input.senderName?.trim()) response.senderName = required(input.senderName, "발신자 이름", 300);
  if (input.subject?.trim()) response.subject = required(input.subject, "수신 제목", 300);
  if (source.providerProof) {
    response.providerProof = providerProof(source.providerProof);
  }
  return response;
}

function providerProof(
  input: CaseResponseInboundProviderProof,
): CaseResponseInboundProviderProof {
  if (
    !/^[a-f0-9]{64}$/u.test(input.payloadSha256) ||
    !/^[a-f0-9]{64}$/u.test(input.originalMessageSha256) ||
    !Number.isSafeInteger(input.originalMessageSizeBytes) ||
    input.originalMessageSizeBytes < 1 ||
    input.originalMessageContentType !== "message/rfc822" ||
    !["empty", "html_sanitized", "text_plain"].includes(input.bodySource)
  ) {
    throw new DomainValidationError(
      "수신 메일 공급자 원본 이벤트 증명이 올바르지 않습니다.",
    );
  }
  return {
    bodySource: input.bodySource,
    bodyTruncated: input.bodyTruncated,
    eventId: required(input.eventId, "공급자 수신 이벤트 식별자", 500),
    originalMessageContentType: "message/rfc822",
    originalMessageSha256: input.originalMessageSha256,
    originalMessageSizeBytes: input.originalMessageSizeBytes,
    originalMessageStoredAt: timestamp(
      input.originalMessageStoredAt,
      "수신 메일 원본 저장 시각",
    ),
    payloadSha256: input.payloadSha256,
    provider: required(input.provider, "수신 메일 공급자", 100),
  };
}

function required(value: string, field: string, maximum: number) {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function timestamp(value: string, field: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  return parsed.toISOString();
}

function responseChannel(value: string) {
  if (value !== "email" && value !== "other" && value !== "platform_form") {
    throw new DomainValidationError("수신 채널이 올바르지 않습니다.");
  }
  return value;
}
