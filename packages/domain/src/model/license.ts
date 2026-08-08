import type {
  CreateLicenseRequest,
  LicenseDomainRule,
  LicenseEffectivityStatus,
  LicenseResponse,
  LicenseStatus,
  LicenseTerms,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";
import { normalizeMonitoringDomain } from "./monitoring-allowlist-entry.js";
import type { WorkDependencies } from "./work.js";

export interface CreateLicenseCommand extends CreateLicenseRequest {
  createdBySubject: string;
  renewedFromLicenseId?: string;
  renewalRootLicenseId?: string;
  revisionNumber?: number;
  templateRevisionNumber?: number;
  terms: LicenseTerms;
  validUntil: string;
  workspaceId: string;
}

export interface ChangeLicenseStatusCommand {
  changedBySubject: string;
  note?: string;
  status: Extract<LicenseStatus, "issued" | "accepted" | "revoked">;
}

export type LicenseSnapshot = Omit<LicenseResponse, "effectivityStatus">;

export class License {
  private constructor(private readonly state: LicenseSnapshot) {}

  static create(
    command: CreateLicenseCommand,
    dependencies: WorkDependencies,
  ): License {
    const validFrom = isoDate(command.validFrom, "라이선스 시작 시각");
    const validUntil = isoDate(command.validUntil, "라이선스 종료 시각");

    if (validFrom >= validUntil) {
      throw new DomainValidationError(
        "라이선스 종료 시각은 시작 시각보다 늦어야 합니다.",
      );
    }

    const now = dependencies.clock.now().toISOString();
    const buyerEmail = optionalEmail(command.buyerEmail);
    const externalReference = optionalText(
      command.externalReference,
      "외부 계약 참조",
      500,
    );
    const id = dependencies.ids.next();
    const revisionNumber = command.revisionNumber ?? 1;
    if (!Number.isSafeInteger(revisionNumber) || revisionNumber < 1) {
      throw new DomainValidationError("라이선스 리비전이 올바르지 않습니다.");
    }
    const renewedFromLicenseId = command.renewedFromLicenseId
      ? requiredText(
          command.renewedFromLicenseId,
          "이전 라이선스 식별자",
          200,
        )
      : undefined;
    if ((revisionNumber === 1) !== (renewedFromLicenseId === undefined)) {
      throw new DomainValidationError(
        "최초 라이선스와 갱신 리비전 연결이 올바르지 않습니다.",
      );
    }
    const renewalRootLicenseId = command.renewalRootLicenseId
      ? requiredText(
          command.renewalRootLicenseId,
          "갱신 루트 라이선스 식별자",
          200,
        )
      : id;
    const snapshot: LicenseSnapshot = {
      buyerName: requiredText(command.buyerName, "구매자 이름", 200),
      createdAt: now,
      createdBySubject: requiredText(
        command.createdBySubject,
        "생성 주체",
        500,
      ),
      domains: normalizeLicenseDomains(command.domains ?? []),
      id,
      renewalRootLicenseId,
      revisionNumber,
      status: "draft",
      terms: normalizeLicenseTerms(command.terms),
      updatedAt: now,
      validFrom,
      validUntil,
      workId: requiredText(command.workId, "작품 식별자", 200),
      workspaceId: requiredText(
        command.workspaceId,
        "작업공간 식별자",
        200,
      ),
    };

    if (buyerEmail) {
      snapshot.buyerEmail = buyerEmail;
    }

    if (externalReference) {
      snapshot.externalReference = externalReference;
    }
    if (renewedFromLicenseId) {
      snapshot.renewedFromLicenseId = renewedFromLicenseId;
    }
    if (command.templateId) {
      snapshot.templateId = requiredText(
        command.templateId,
        "라이선스 템플릿 식별자",
        200,
      );
      if (!command.templateRevisionNumber) {
        throw new DomainValidationError(
          "라이선스 템플릿 리비전이 필요합니다.",
        );
      }
      snapshot.templateRevisionNumber = command.templateRevisionNumber;
    }

    return new License(snapshot);
  }

  static restore(snapshot: LicenseSnapshot): License {
    return new License(structuredClone(snapshot));
  }

  changeStatus(
    command: ChangeLicenseStatusCommand,
    dependencies: WorkDependencies,
  ): void {
    if (this.state.status === command.status) {
      return;
    }

    if (!ALLOWED_TRANSITIONS[this.state.status].includes(command.status)) {
      throw new DomainConflictError(
        `${this.state.status} 라이선스를 ${command.status} 상태로 변경할 수 없습니다.`,
      );
    }

    const changedBySubject = requiredText(
      command.changedBySubject,
      "변경 주체",
      500,
    );
    const now = dependencies.clock.now().toISOString();

    if (command.status !== "revoked" && now >= this.state.validUntil) {
      throw new DomainConflictError(
        "종료 시각이 지난 라이선스는 발급하거나 수락할 수 없습니다.",
      );
    }

    this.state.status = command.status;
    this.state.updatedAt = now;

    if (command.status === "issued") {
      this.state.issuedAt = now;
      this.state.issuedBySubject = changedBySubject;
    } else if (command.status === "accepted") {
      this.state.acceptedAt = now;
      this.state.acceptedBySubject = changedBySubject;
    } else {
      this.state.revokedAt = now;
      this.state.revokedBySubject = changedBySubject;
      const reason = optionalText(
        command.note,
        "취소 사유",
        2_000,
      );

      if (reason) {
        this.state.revocationReason = reason;
      }
    }
  }

  snapshot(): LicenseSnapshot {
    return structuredClone(this.state);
  }
}

export function presentLicense(
  snapshot: LicenseSnapshot,
  now: Date,
): LicenseResponse {
  return {
    ...structuredClone(snapshot),
    effectivityStatus: licenseEffectivity(snapshot, now),
  };
}

export function licenseEffectivity(
  snapshot: Pick<
    LicenseSnapshot,
    "status" | "validFrom" | "validUntil"
  >,
  now: Date,
): LicenseEffectivityStatus {
  if (snapshot.status === "revoked") {
    return "revoked";
  }

  if (snapshot.status !== "accepted") {
    return "inactive";
  }

  const timestamp = now.toISOString();

  if (timestamp < snapshot.validFrom) {
    return "scheduled";
  }

  return timestamp < snapshot.validUntil ? "active" : "expired";
}

const ALLOWED_TRANSITIONS: Record<LicenseStatus, LicenseStatus[]> = {
  accepted: ["revoked"],
  draft: ["issued", "revoked"],
  issued: ["accepted", "revoked"],
  revoked: [],
};

export function normalizeLicenseDomains(
  domains: LicenseDomainRule[],
): LicenseDomainRule[] {
  if (domains.length > 100) {
    throw new DomainValidationError(
      "라이선스 허용 도메인은 100개 이하여야 합니다.",
    );
  }

  const unique = new Map<string, LicenseDomainRule>();

  for (const rule of domains) {
    const normalized: LicenseDomainRule = {
      domain: normalizeMonitoringDomain(rule.domain),
      includeSubdomains: rule.includeSubdomains,
    };
    unique.set(
      `${normalized.domain}:${normalized.includeSubdomains}`,
      normalized,
    );
  }

  return [...unique.values()].sort(
    (left, right) =>
      left.domain.localeCompare(right.domain) ||
      Number(left.includeSubdomains) - Number(right.includeSubdomains),
  );
}

export function normalizeLicenseTerms(terms: LicenseTerms): LicenseTerms {
  const amountMicros = terms.amountMicros.trim();

  if (!/^\d{1,100}$/u.test(amountMicros)) {
    throw new DomainValidationError(
      "라이선스 금액은 0 이상의 마이크로 단위 정수여야 합니다.",
    );
  }

  const currency = terms.currency.trim().toUpperCase();

  if (!/^[A-Z]{3}$/u.test(currency)) {
    throw new DomainValidationError(
      "라이선스 통화는 ISO 4217 형식의 영문 3자여야 합니다.",
    );
  }

  const media = normalizedTextList(terms.media, "이용 매체");
  const territories = normalizedTextList(
    terms.territories,
    "이용 국가 또는 지역",
  );

  if (media.length === 0 || territories.length === 0) {
    throw new DomainValidationError(
      "이용 매체와 이용 국가 또는 지역을 하나 이상 입력해야 합니다.",
    );
  }

  const normalized: LicenseTerms = {
    allowAiTraining: terms.allowAiTraining,
    allowMerchandise: terms.allowMerchandise,
    allowModification: terms.allowModification,
    allowRedistribution: terms.allowRedistribution,
    allowSublicensing: terms.allowSublicensing,
    amountMicros: BigInt(amountMicros).toString(),
    creditRequired: terms.creditRequired,
    currency,
    exclusive: terms.exclusive,
    media,
    paymentStatus: terms.paymentStatus,
    territories,
    usageType: terms.usageType,
  };
  const creditText = optionalText(
    terms.creditText,
    "크레딧 문구",
    2_000,
  );

  if (creditText) {
    normalized.creditText = creditText;
  }

  if (terms.impressionLimit !== undefined) {
    normalized.impressionLimit = positiveInteger(
      terms.impressionLimit,
      "노출 한도",
    );
  }

  if (terms.quantityLimit !== undefined) {
    normalized.quantityLimit = positiveInteger(
      terms.quantityLimit,
      "발행 수량",
    );
  }

  return normalized;
}

function normalizedTextList(values: string[], label: string): string[] {
  if (values.length > 100) {
    throw new DomainValidationError(`${label}는 100개 이하여야 합니다.`);
  }

  return [...new Set(values.map((value) => requiredText(value, label, 200)))];
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new DomainValidationError(`${label}는 양의 정수여야 합니다.`);
  }

  return value;
}

function isoDate(value: string, label: string): string {
  const timestamp = Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }

  return new Date(timestamp).toISOString();
}

function optionalEmail(value: string | undefined): string | undefined {
  const email = optionalText(value, "구매자 이메일", 320)?.toLowerCase();

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new DomainValidationError("구매자 이메일이 올바르지 않습니다.");
  }

  return email;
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
