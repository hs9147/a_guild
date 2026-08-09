import type {
  MonitoringProviderCallStatus,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";

export interface MonitoringProviderPricingSnapshot {
  currency: string;
  pricingVersion: string;
  unitPriceMicros: number;
}

export interface MonitoringProviderCallRecord {
  currency?: string;
  errorCode?: string;
  finishedAt?: string;
  id: string;
  monitoringRunId: string;
  pricingVersion?: string;
  provider: string;
  providerRequestId?: string;
  requestedUnits: number;
  startedAt: string;
  status: MonitoringProviderCallStatus;
  unitType: string;
  unitPriceMicros?: number;
  updatedAt: string;
  workId: string;
  workspaceId: string;
}

export function normalizeMonitoringProviderRequestId(
  value: string,
): string {
  const normalized = value.trim();

  if (
    !normalized ||
    normalized.length > 500 ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new DomainValidationError(
      "공급자 요청 식별자는 1~500자여야 합니다.",
    );
  }

  return normalized;
}

export function normalizeMonitoringProviderPricingSnapshot(
  input: MonitoringProviderPricingSnapshot,
): MonitoringProviderPricingSnapshot {
  const currency = input.currency.trim().toUpperCase();
  const pricingVersion = input.pricingVersion.trim();

  if (!/^[A-Z]{3}$/u.test(currency)) {
    throw new DomainValidationError(
      "공급자 단가 통화는 ISO 4217 형식의 세 글자여야 합니다.",
    );
  }

  if (
    !pricingVersion ||
    pricingVersion.length > 100
  ) {
    throw new DomainValidationError(
      "공급자 단가 버전은 1~100자여야 합니다.",
    );
  }

  if (
    !Number.isSafeInteger(input.unitPriceMicros) ||
    input.unitPriceMicros < 0
  ) {
    throw new DomainValidationError(
      "공급자 단가는 0 이상의 안전한 정수 마이크로 단위여야 합니다.",
    );
  }

  return {
    currency,
    pricingVersion,
    unitPriceMicros: input.unitPriceMicros,
  };
}
