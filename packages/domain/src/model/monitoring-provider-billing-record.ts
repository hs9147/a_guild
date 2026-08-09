import type {
  MonitoringProviderBillingRecordResponse,
  ReconcileMonitoringProviderCallRequest,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { WorkDependencies } from "./work.js";

export interface CreateMonitoringProviderBillingRecordCommand {
  callId: string;
  correctionReason?: string;
  createdBySubject: string;
  idempotencyKey?: string;
  input: ReconcileMonitoringProviderCallRequest;
  revisionNumber?: number;
  supersedesBillingRecordId?: string;
  workspaceId: string;
}

export function createMonitoringProviderBillingRecord(
  command: CreateMonitoringProviderBillingRecordCommand,
  dependencies: WorkDependencies,
): MonitoringProviderBillingRecordResponse {
  const workspaceId = requiredText(
    command.workspaceId,
    "작업공간 식별자",
    200,
  );
  const callId = requiredText(
    command.callId,
    "공급자 호출 식별자",
    200,
  );
  const createdBySubject = requiredText(
    command.createdBySubject,
    "청구 대조 수행자",
    500,
  );
  const providerReference = optionalText(
    command.input.providerReference,
    "공급자 청구 참조",
    500,
  );
  const note = optionalText(
    command.input.note,
    "청구 대조 메모",
    2_000,
  );
  const revisionNumber = command.revisionNumber ?? 1;

  if (!Number.isSafeInteger(revisionNumber) || revisionNumber < 1) {
    throw new DomainValidationError(
      "청구 대조 리비전 번호는 1 이상의 정수여야 합니다.",
    );
  }

  const correctionReason = optionalText(
    command.correctionReason,
    "청구 정정 사유",
    2_000,
  );
  const idempotencyKey = optionalText(
    command.idempotencyKey,
    "청구 정정 멱등 키",
    200,
  );
  const supersedesBillingRecordId = optionalText(
    command.supersedesBillingRecordId,
    "이전 청구 대조 식별자",
    200,
  );

  if (
    (revisionNumber === 1 &&
      (correctionReason || idempotencyKey || supersedesBillingRecordId)) ||
    (revisionNumber > 1 &&
      (!correctionReason || !idempotencyKey || !supersedesBillingRecordId))
  ) {
    throw new DomainValidationError(
      "최초 청구 대조와 정정 리비전의 감사 정보가 올바르지 않습니다.",
    );
  }
  const now = dependencies.clock.now().toISOString();
  const record: MonitoringProviderBillingRecordResponse = {
    billableUnits: 0,
    createdAt: now,
    createdBySubject,
    id: dependencies.ids.next(),
    monitoringProviderCallId: callId,
    reconciledAt: now,
    revisionNumber,
    status: command.input.status,
    workspaceId,
  };

  if (correctionReason) {
    record.correctionReason = correctionReason;
  }

  if (idempotencyKey) {
    record.idempotencyKey = idempotencyKey;
  }

  if (supersedesBillingRecordId) {
    record.supersedesBillingRecordId = supersedesBillingRecordId;
  }

  if (providerReference) {
    record.providerReference = providerReference;
  }

  if (note) {
    record.note = note;
  }

  if (command.input.status === "billed") {
    const currency = command.input.currency.trim().toUpperCase();

    if (!/^[A-Z]{3}$/u.test(currency)) {
      throw new DomainValidationError(
        "확정 청구 통화는 ISO 4217 형식의 세 글자여야 합니다.",
      );
    }

    if (
      !Number.isSafeInteger(command.input.billableUnits) ||
      command.input.billableUnits < 0
    ) {
      throw new DomainValidationError(
        "확정 과금 단위는 0 이상의 안전한 정수여야 합니다.",
      );
    }

    const amountMicros = command.input.amountMicros.trim();

    if (
      !/^(?:0|[1-9][0-9]*)$/u.test(amountMicros) ||
      amountMicros.length > 30
    ) {
      throw new DomainValidationError(
        "확정 청구 금액은 30자리 이하의 0 이상 마이크로 정수 문자열이어야 합니다.",
      );
    }

    record.amountMicros = amountMicros;
    record.billableUnits = command.input.billableUnits;
    record.currency = currency;
  }

  return record;
}

function requiredText(
  value: string,
  label: string,
  maximumLength: number,
): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new DomainValidationError(`${label}가 필요합니다.`);
  }

  if (normalized.length > maximumLength) {
    throw new DomainValidationError(
      `${label}는 ${maximumLength}자 이하여야 합니다.`,
    );
  }

  return normalized;
}

function optionalText(
  value: string | undefined,
  label: string,
  maximumLength: number,
): string | undefined {
  const normalized = value?.trim();

  if (!normalized) {
    return undefined;
  }

  if (normalized.length > maximumLength) {
    throw new DomainValidationError(
      `${label}는 ${maximumLength}자 이하여야 합니다.`,
    );
  }

  return normalized;
}
