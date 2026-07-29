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
  requestedUnits: number;
  startedAt: string;
  status: MonitoringProviderCallStatus;
  unitType: string;
  unitPriceMicros?: number;
  updatedAt: string;
  workId: string;
  workspaceId: string;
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
