import type {
  CaseResponseChannel,
  CaseResponseResponse,
  CaseResponseRevisionResponse,
  CaseResponseStatus,
  CaseResponseType,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainValidationError } from "../errors.js";

export type CaseResponseSnapshot = CaseResponseResponse;

export interface CreateCaseResponseInput {
  body: string;
  caseId: string;
  channel: CaseResponseChannel;
  createdAt: string;
  createdBySubject: string;
  id: string;
  recipientAddress: string;
  recipientName?: string;
  responseType: CaseResponseType;
  subject: string;
  workspaceId: string;
}

export interface ReviseCaseResponseInput {
  body: string;
  channel: CaseResponseChannel;
  createdBySubject: string;
  recipientAddress: string;
  recipientName?: string;
  subject: string;
}

export class CaseResponse {
  private constructor(private readonly state: CaseResponseSnapshot) {}

  static create(input: CreateCaseResponseInput): CaseResponse {
    const createdAt = timestamp(input.createdAt, "생성 시각");
    const revision = revisionContent(input, 1, createdAt);
    return new CaseResponse({
      caseId: requiredText(input.caseId, "사건 식별자", 200),
      createdAt,
      createdBySubject: requiredText(
        input.createdBySubject,
        "생성 주체",
        500,
      ),
      currentRevisionNumber: 1,
      id: requiredText(input.id, "대응 문서 식별자", 200),
      responseType: responseType(input.responseType),
      revisions: [revision],
      status: "draft",
      updatedAt: createdAt,
      workspaceId: requiredText(
        input.workspaceId,
        "작업공간 식별자",
        200,
      ),
    });
  }

  static restore(snapshot: CaseResponseSnapshot): CaseResponse {
    return new CaseResponse(structuredClone(snapshot));
  }

  revise(input: ReviseCaseResponseInput, now: Date): boolean {
    const createdAt = now.toISOString();
    const next = revisionContent(
      input,
      this.state.currentRevisionNumber + 1,
      createdAt,
    );
    const current = this.currentRevision();
    if (sameContent(current, next)) {
      return false;
    }
    this.state.revisions.push(next);
    this.state.currentRevisionNumber = next.revisionNumber;
    this.state.status = "draft";
    this.state.updatedAt = createdAt;
    delete this.state.approvedAt;
    delete this.state.approvedBySubject;
    delete this.state.approvedRevisionNumber;
    return true;
  }

  approve(approvedBySubject: string, now: Date): boolean {
    if (this.state.status === "approved") {
      return false;
    }
    if (this.state.status !== "draft") {
      throw new DomainConflictError(
        "초안 상태의 대응 문서만 승인할 수 있습니다.",
      );
    }
    const approvedAt = now.toISOString();
    this.state.approvedAt = approvedAt;
    this.state.approvedBySubject = requiredText(
      approvedBySubject,
      "승인 주체",
      500,
    );
    this.state.approvedRevisionNumber =
      this.state.currentRevisionNumber;
    this.state.status = "approved";
    this.state.updatedAt = approvedAt;
    return true;
  }

  currentRevision(): CaseResponseRevisionResponse {
    const revision = this.state.revisions.find(
      (item) =>
        item.revisionNumber === this.state.currentRevisionNumber,
    );
    if (!revision) {
      throw new DomainConflictError(
        "대응 문서의 현재 리비전을 찾을 수 없습니다.",
      );
    }
    return structuredClone(revision);
  }

  snapshot(): CaseResponseSnapshot {
    return structuredClone(this.state);
  }
}

function revisionContent(
  input: ReviseCaseResponseInput,
  revisionNumber: number,
  createdAt: string,
): CaseResponseRevisionResponse {
  if (!Number.isSafeInteger(revisionNumber) || revisionNumber < 1) {
    throw new DomainValidationError("대응 문서 리비전이 올바르지 않습니다.");
  }
  const revision: CaseResponseRevisionResponse = {
    body: requiredText(input.body, "대응 문서 본문", 20_000),
    channel: channel(input.channel),
    createdAt: timestamp(createdAt, "리비전 생성 시각"),
    createdBySubject: requiredText(
      input.createdBySubject,
      "리비전 생성 주체",
      500,
    ),
    recipientAddress: requiredText(
      input.recipientAddress,
      "수신 주소",
      500,
    ),
    revisionNumber,
    subject: requiredText(input.subject, "대응 문서 제목", 300),
  };
  const recipientName = input.recipientName?.trim();
  if (recipientName) {
    revision.recipientName = requiredText(
      recipientName,
      "수신자 이름",
      300,
    );
  }
  return revision;
}

function sameContent(
  left: CaseResponseRevisionResponse,
  right: CaseResponseRevisionResponse,
): boolean {
  return (
    left.body === right.body &&
    left.channel === right.channel &&
    left.recipientAddress === right.recipientAddress &&
    left.recipientName === right.recipientName &&
    left.subject === right.subject
  );
}

function responseType(value: CaseResponseType): CaseResponseType {
  if (
    value !== "attribution_request" &&
    value !== "license_offer" &&
    value !== "takedown_request"
  ) {
    throw new DomainValidationError("대응 문서 유형이 올바르지 않습니다.");
  }
  return value;
}

function channel(value: CaseResponseChannel): CaseResponseChannel {
  if (value !== "email" && value !== "other" && value !== "platform_form") {
    throw new DomainValidationError("대응 채널이 올바르지 않습니다.");
  }
  return value;
}

function requiredText(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return parsed.toISOString();
}
