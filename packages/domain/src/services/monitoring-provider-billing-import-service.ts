import { createHash } from "node:crypto";

import type {
  ImportMonitoringProviderBillingExportRequest,
  ImportMonitoringProviderBillingExportRowRequest,
  MonitoringProviderBillingImportResponse,
  MonitoringProviderBillingImportRowResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { normalizeMonitoringProviderRequestId } from "../model/monitoring-provider-call.js";
import type { WorkDependencies } from "../model/work.js";
import type { MonitoringProviderBillingImportRepository } from "../ports/monitoring-provider-billing-import-repository.js";
import type { MonitoringProviderBillingRepository } from "../ports/monitoring-provider-billing-repository.js";
import type { MonitoringProviderCallRepository } from "../ports/monitoring-provider-call-repository.js";

const MAX_IMPORT_ROWS = 1_000;

interface NormalizedBillingExportRow {
  amountMicros: string;
  billableUnits: number;
  currency: string;
  providerReference: string;
  providerRequestId?: string;
  usageEndedAt?: string;
  usageStartedAt?: string;
}

export interface ListMonitoringProviderBillingImportsQuery {
  limit?: number;
  provider?: string;
  workspaceId: string;
}

export class MonitoringProviderBillingImportService {
  constructor(
    private readonly calls: MonitoringProviderCallRepository,
    private readonly billing: MonitoringProviderBillingRepository,
    private readonly imports: MonitoringProviderBillingImportRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async importExport(
    workspaceId: string,
    importedBySubject: string,
    input: ImportMonitoringProviderBillingExportRequest,
  ) {
    const normalizedWorkspaceId = requiredText(
      workspaceId,
      "작업공간 식별자",
      200,
    );
    const normalizedSubject = requiredText(
      importedBySubject,
      "청구 export 가져오기 수행자",
      500,
    );
    const provider = requiredText(input.provider, "공급자", 100);
    const sourceReference = requiredText(
      input.sourceReference,
      "청구 export 출처",
      500,
    );
    const sourceSha256 = sha256(input.sourceSha256, "청구 export SHA-256");
    const periodStartedAt = timestamp(
      input.periodStartedAt,
      "청구 기간 시작 시각",
    );
    const periodEndedAt = timestamp(
      input.periodEndedAt,
      "청구 기간 종료 시각",
    );

    if (periodStartedAt > periodEndedAt) {
      throw new DomainValidationError(
        "청구 기간 시작 시각은 종료 시각보다 늦을 수 없습니다.",
      );
    }
    if (!Array.isArray(input.rows) || input.rows.length < 1) {
      throw new DomainValidationError(
        "청구 export에는 한 개 이상의 행이 필요합니다.",
      );
    }
    if (input.rows.length > MAX_IMPORT_ROWS) {
      throw new DomainValidationError(
        `청구 export는 한 번에 ${MAX_IMPORT_ROWS}행까지 가져올 수 있습니다.`,
      );
    }

    const normalizedRows = input.rows.map(normalizeRow);
    const normalizedSha256 = createHash("sha256")
      .update(
        JSON.stringify({
          periodEndedAt,
          periodStartedAt,
          provider,
          rows: normalizedRows,
        }),
      )
      .digest("hex");
    const requestIdCounts = new Map<string, number>();
    for (const row of normalizedRows) {
      if (row.providerRequestId) {
        requestIdCounts.set(
          row.providerRequestId,
          (requestIdCounts.get(row.providerRequestId) ?? 0) + 1,
        );
      }
    }
    const providerRequestIds = [...requestIdCounts.keys()];
    const calls = await this.calls.findByProviderRequestIds(
      normalizedWorkspaceId,
      provider,
      providerRequestIds,
    );
    const callsByRequestId = new Map<string, typeof calls>();
    for (const call of calls) {
      if (!call.providerRequestId) continue;
      const existing = callsByRequestId.get(call.providerRequestId) ?? [];
      existing.push(call);
      callsByRequestId.set(call.providerRequestId, existing);
    }
    const uniquelyMatchedCallIds = normalizedRows.flatMap((row) => {
      if (
        !row.providerRequestId ||
        requestIdCounts.get(row.providerRequestId) !== 1
      ) {
        return [];
      }
      const candidates = callsByRequestId.get(row.providerRequestId) ?? [];
      return candidates.length === 1 ? [candidates[0]!.id] : [];
    });
    const currentBilling = await this.billing.findByCallIds(
      normalizedWorkspaceId,
      uniquelyMatchedCallIds,
    );
    const billingByCallId = new Map(
      currentBilling.map((record) => [
        record.monitoringProviderCallId,
        record,
      ]),
    );
    const importId = this.dependencies.ids.next();
    const rows: MonitoringProviderBillingImportRowResponse[] =
      normalizedRows.map((row, index) => {
        const candidates = row.providerRequestId
          ? (callsByRequestId.get(row.providerRequestId) ?? [])
          : [];
        const duplicateExportRequestId = Boolean(
          row.providerRequestId &&
            (requestIdCounts.get(row.providerRequestId) ?? 0) > 1,
        );
        const matchedCall =
          !duplicateExportRequestId && candidates.length === 1
            ? candidates[0]
            : undefined;
        const existingBilling = matchedCall
          ? billingByCallId.get(matchedCall.id)
          : undefined;
        const base: MonitoringProviderBillingImportRowResponse = {
          amountMicros: row.amountMicros,
          billableUnits: row.billableUnits,
          candidateCallCount: candidates.length,
          currency: row.currency,
          id: this.dependencies.ids.next(),
          importId,
          matchReason: !row.providerRequestId
            ? "missing_request_id"
            : duplicateExportRequestId
              ? "duplicate_export_request_id"
              : candidates.length === 0
                ? "no_matching_call"
                : candidates.length === 1
                  ? "exact_request_id"
                  : "multiple_matching_calls",
          matchStatus: matchedCall
            ? "matched"
            : duplicateExportRequestId || candidates.length > 1
              ? "ambiguous"
              : "unmatched",
          providerReference: row.providerReference,
          rowNumber: index + 1,
          workspaceId: normalizedWorkspaceId,
          ...(row.providerRequestId
            ? { providerRequestId: row.providerRequestId }
            : {}),
          ...(row.usageEndedAt ? { usageEndedAt: row.usageEndedAt } : {}),
          ...(row.usageStartedAt
            ? { usageStartedAt: row.usageStartedAt }
            : {}),
        };

        if (matchedCall) {
          base.matchedCallId = matchedCall.id;
          base.recommendedReconciliation = {
            amountMicros: row.amountMicros,
            billableUnits: row.billableUnits,
            currency: row.currency,
            providerReference: row.providerReference,
            status: "billed",
          };
        }
        if (existingBilling) {
          base.existingBillingRecordId = existingBilling.id;
        }
        return base;
      });
    const importedAt = this.dependencies.clock.now().toISOString();
    const record: MonitoringProviderBillingImportResponse = {
      ambiguousRowCount: rows.filter(
        (row) => row.matchStatus === "ambiguous",
      ).length,
      id: importId,
      importedAt,
      importedBySubject: normalizedSubject,
      matchedRowCount: rows.filter(
        (row) => row.matchStatus === "matched",
      ).length,
      normalizedSha256,
      periodEndedAt,
      periodStartedAt,
      provider,
      rowCount: rows.length,
      sourceReference,
      sourceSha256,
      unmatchedRowCount: rows.filter(
        (row) => row.matchStatus === "unmatched",
      ).length,
      workspaceId: normalizedWorkspaceId,
    };
    const saved = await this.imports.save({ record, rows });

    if (
      !saved.created &&
      (saved.record.normalizedSha256 !== normalizedSha256 ||
        saved.record.periodStartedAt !== periodStartedAt ||
        saved.record.periodEndedAt !== periodEndedAt)
    ) {
      throw new DomainConflictError(
        "같은 원본 SHA-256으로 다른 청구 export가 이미 기록되었습니다.",
      );
    }

    return saved;
  }

  async list(input: ListMonitoringProviderBillingImportsQuery) {
    const workspaceId = requiredText(
      input.workspaceId,
      "작업공간 식별자",
      200,
    );
    const limit = input.limit ?? 50;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
      throw new DomainValidationError(
        "청구 export 조회 개수는 1~200이어야 합니다.",
      );
    }
    return this.imports.findAll({
      limit,
      ...(input.provider !== undefined
        ? { provider: requiredText(input.provider, "공급자", 100) }
        : {}),
      workspaceId,
    });
  }

  async rows(
    workspaceId: string,
    importId: string,
  ): Promise<MonitoringProviderBillingImportRowResponse[]> {
    const normalizedWorkspaceId = requiredText(
      workspaceId,
      "작업공간 식별자",
      200,
    );
    const normalizedImportId = requiredText(
      importId,
      "청구 export 가져오기 식별자",
      200,
    );
    if (
      !(await this.imports.findById(
        normalizedWorkspaceId,
        normalizedImportId,
      ))
    ) {
      throw new DomainNotFoundError(
        "청구 export 가져오기 기록을 찾을 수 없습니다.",
      );
    }
    return this.imports.findRows(
      normalizedWorkspaceId,
      normalizedImportId,
    );
  }
}

function normalizeRow(
  input: ImportMonitoringProviderBillingExportRowRequest,
): NormalizedBillingExportRow {
  const billableUnits = input.billableUnits;
  if (!Number.isSafeInteger(billableUnits) || billableUnits < 0) {
    throw new DomainValidationError(
      "청구 export 과금 단위는 0 이상의 안전한 정수여야 합니다.",
    );
  }
  const amountMicros = input.amountMicros.trim();
  if (!/^(?:0|[1-9][0-9]*)$/u.test(amountMicros) || amountMicros.length > 30) {
    throw new DomainValidationError(
      "청구 export 금액은 30자리 이하의 0 이상 마이크로 정수 문자열이어야 합니다.",
    );
  }
  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/u.test(currency)) {
    throw new DomainValidationError(
      "청구 export 통화는 ISO 4217 형식의 세 글자여야 합니다.",
    );
  }
  const usageStartedAt = input.usageStartedAt
    ? timestamp(input.usageStartedAt, "사용량 시작 시각")
    : undefined;
  const usageEndedAt = input.usageEndedAt
    ? timestamp(input.usageEndedAt, "사용량 종료 시각")
    : undefined;
  if (Boolean(usageStartedAt) !== Boolean(usageEndedAt)) {
    throw new DomainValidationError(
      "사용량 시작·종료 시각은 함께 제공해야 합니다.",
    );
  }
  if (usageStartedAt && usageEndedAt && usageStartedAt > usageEndedAt) {
    throw new DomainValidationError(
      "사용량 시작 시각은 종료 시각보다 늦을 수 없습니다.",
    );
  }

  return {
    amountMicros,
    billableUnits,
    currency,
    providerReference: requiredText(
      input.providerReference,
      "공급자 청구 참조",
      500,
    ),
    ...(input.providerRequestId?.trim()
      ? {
          providerRequestId: normalizeMonitoringProviderRequestId(
            input.providerRequestId,
          ),
        }
      : {}),
    ...(usageEndedAt ? { usageEndedAt } : {}),
    ...(usageStartedAt ? { usageStartedAt } : {}),
  };
}

function sha256(value: string, label: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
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

function requiredText(
  value: string,
  label: string,
  maximumLength: number,
): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > maximumLength ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new DomainValidationError(
      `${label}는 1~${maximumLength}자의 안전한 문자열이어야 합니다.`,
    );
  }
  return normalized;
}
