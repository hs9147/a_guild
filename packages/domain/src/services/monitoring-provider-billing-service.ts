import type {
  CorrectMonitoringProviderCallBillingRequest,
  MonitoringProviderBillingRecordResponse,
  MonitoringProviderCallResponse,
  ReconcileMonitoringProviderCallRequest,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createMonitoringProviderBillingRecord } from "../model/monitoring-provider-billing-record.js";
import { normalizeMonitoringProviderRequestId } from "../model/monitoring-provider-call.js";
import type { WorkDependencies } from "../model/work.js";
import type { MonitoringProviderBillingRepository } from "../ports/monitoring-provider-billing-repository.js";
import type {
  FindMonitoringProviderCallsInput,
  MonitoringProviderCallRepository,
} from "../ports/monitoring-provider-call-repository.js";

export interface ListMonitoringProviderCallsInput {
  from?: string;
  limit?: number;
  monitoringRunId?: string;
  provider?: string;
  providerRequestId?: string;
  status?: FindMonitoringProviderCallsInput["status"];
  to?: string;
  workId?: string;
  workspaceId: string;
}

export class MonitoringProviderBillingService {
  constructor(
    private readonly calls: MonitoringProviderCallRepository,
    private readonly billing: MonitoringProviderBillingRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async list(
    input: ListMonitoringProviderCallsInput,
  ): Promise<MonitoringProviderCallResponse[]> {
    const normalized = normalizeListInput(
      input,
      this.dependencies.clock.now(),
    );
    const calls = await this.calls.findAll(normalized);
    const billing = await this.billing.findByCallIds(
      normalized.workspaceId,
      calls.map((call) => call.id),
    );
    const billingByCallId = new Map(
      billing.map((record) => [
        record.monitoringProviderCallId,
        record,
      ]),
    );

    return calls.map((call) => {
      const record = billingByCallId.get(call.id);

      return {
        ...structuredClone(call),
        ...(record ? { billing: structuredClone(record) } : {}),
      };
    });
  }

  async reconcile(
    workspaceId: string,
    callId: string,
    createdBySubject: string,
    input: ReconcileMonitoringProviderCallRequest,
  ): Promise<MonitoringProviderBillingRecordResponse> {
    const record = createMonitoringProviderBillingRecord(
      {
        callId,
        createdBySubject,
        input,
        workspaceId,
      },
      this.dependencies,
    );
    const call = await this.calls.findById(
      record.workspaceId,
      record.monitoringProviderCallId,
    );

    if (!call) {
      throw new DomainNotFoundError(
        "청구를 대조할 공급자 호출을 찾을 수 없습니다.",
      );
    }

    const saved = await this.billing.save(record);

    if (
      !saved.created &&
      !sameReconciliation(saved.record, record)
    ) {
      throw new DomainConflictError(
        "이 공급자 호출에는 다른 청구 대조 결과가 이미 있습니다.",
      );
    }

    return saved.record;
  }

  async history(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    const normalizedWorkspaceId = required(
      workspaceId,
      "작업공간 식별자",
    );
    const normalizedCallId = required(
      callId,
      "공급자 호출 식별자",
    );
    const call = await this.calls.findById(
      normalizedWorkspaceId,
      normalizedCallId,
    );

    if (!call) {
      throw new DomainNotFoundError(
        "청구 이력을 조회할 공급자 호출을 찾을 수 없습니다.",
      );
    }

    return this.billing.findAllByCallId(
      normalizedWorkspaceId,
      normalizedCallId,
    );
  }

  async correct(
    workspaceId: string,
    callId: string,
    createdBySubject: string,
    idempotencyKey: string,
    input: CorrectMonitoringProviderCallBillingRequest,
  ): Promise<MonitoringProviderBillingRecordResponse> {
    const history = await this.history(workspaceId, callId);
    const current = history[0];

    if (!current) {
      throw new DomainConflictError(
        "최초 청구 대조를 기록한 뒤 정정할 수 있습니다.",
      );
    }

    const { correctionReason, ...reconciliation } = input;
    const candidate = createMonitoringProviderBillingRecord(
      {
        callId,
        correctionReason: required(
          correctionReason,
          "청구 정정 사유",
          2_000,
        ),
        createdBySubject,
        idempotencyKey: required(
          idempotencyKey,
          "청구 정정 멱등 키",
          200,
        ),
        input: reconciliation,
        revisionNumber: current.revisionNumber + 1,
        supersedesBillingRecordId: current.id,
        workspaceId,
      },
      this.dependencies,
    );
    const saved = await this.billing.appendCorrection(candidate);

    if (!saved.created && !sameCorrection(saved.record, candidate)) {
      throw new DomainConflictError(
        "같은 멱등 키로 다른 청구 정정 요청이 이미 기록되었습니다.",
      );
    }

    return saved.record;
  }
}

function normalizeListInput(
  input: ListMonitoringProviderCallsInput,
  now: Date,
): FindMonitoringProviderCallsInput {
  const workspaceId = required(input.workspaceId, "작업공간 식별자");
  const to = timestamp(input.to ?? now.toISOString(), "조회 종료 시각");
  const from = timestamp(
    input.from ??
      new Date(new Date(to).getTime() - 24 * 60 * 60 * 1_000).toISOString(),
    "조회 시작 시각",
  );
  const limit = input.limit ?? 50;

  if (new Date(from).getTime() > new Date(to).getTime()) {
    throw new DomainValidationError(
      "조회 시작 시각은 종료 시각보다 늦을 수 없습니다.",
    );
  }

  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new DomainValidationError(
      "공급자 호출 조회 개수는 1~200이어야 합니다.",
    );
  }

  return {
    from,
    limit,
    ...(input.monitoringRunId?.trim()
      ? { monitoringRunId: input.monitoringRunId.trim() }
      : {}),
    ...(input.provider?.trim()
      ? { provider: input.provider.trim() }
      : {}),
    ...(input.providerRequestId?.trim()
      ? {
          providerRequestId: normalizeMonitoringProviderRequestId(
            input.providerRequestId,
          ),
        }
      : {}),
    ...(input.status ? { status: input.status } : {}),
    to,
    ...(input.workId?.trim() ? { workId: input.workId.trim() } : {}),
    workspaceId,
  };
}

function sameReconciliation(
  left: MonitoringProviderBillingRecordResponse,
  right: MonitoringProviderBillingRecordResponse,
): boolean {
  return (
    left.workspaceId === right.workspaceId &&
    left.monitoringProviderCallId === right.monitoringProviderCallId &&
    left.status === right.status &&
    left.billableUnits === right.billableUnits &&
    left.amountMicros === right.amountMicros &&
    left.currency === right.currency &&
    left.providerReference === right.providerReference &&
    left.note === right.note
  );
}

function sameCorrection(
  left: MonitoringProviderBillingRecordResponse,
  right: MonitoringProviderBillingRecordResponse,
): boolean {
  return (
    sameReconciliation(left, right) &&
    left.correctionReason === right.correctionReason &&
    left.idempotencyKey === right.idempotencyKey
  );
}

function required(
  value: string,
  label: string,
  maximumLength = Number.POSITIVE_INFINITY,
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

function timestamp(value: string, label: string): string {
  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }

  return parsed.toISOString();
}
