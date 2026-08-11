import type {
  CreateMonitoringProviderBillingFetchConfigurationRequest,
  MonitoringProviderBillingFetchConfigurationResponse,
  UpdateMonitoringProviderBillingFetchConfigurationRequest,
} from "@artist-guild/contracts";

import {
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type { MonitoringProviderBillingFetchRepository } from "../ports/monitoring-provider-billing-fetch-repository.js";

const DEFAULT_INTERVAL_MS = 24 * 60 * 60_000;
const MINIMUM_INTERVAL_MS = 60_000;
const MAXIMUM_INTERVAL_MS = 31 * 24 * 60 * 60_000;
const MAXIMUM_LOOKBACK_MS = 90 * 24 * 60 * 60_000;

export class MonitoringProviderBillingFetchConfigurationService {
  constructor(
    private readonly repository: Pick<
      MonitoringProviderBillingFetchRepository,
      | "createConfiguration"
      | "findAllConfigurations"
      | "findConfigurationById"
      | "findRuns"
      | "updateConfiguration"
    >,
    private readonly dependencies: WorkDependencies,
  ) {}

  async create(
    workspaceId: string,
    subject: string,
    input: CreateMonitoringProviderBillingFetchConfigurationRequest,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse> {
    const normalizedWorkspaceId = requiredText(
      workspaceId,
      "작업공간 식별자",
      200,
    );
    const normalizedSubject = requiredText(
      subject,
      "청구 fetch 설정 생성 주체",
      500,
    );
    const intervalMs = interval(input.intervalMs ?? DEFAULT_INTERVAL_MS);
    const now = this.dependencies.clock.now().toISOString();
    const record: MonitoringProviderBillingFetchConfigurationResponse = {
      createdAt: now,
      createdBySubject: normalizedSubject,
      enabled: input.enabled ?? true,
      endpointUrl: endpoint(input.endpointUrl),
      id: this.dependencies.ids.next(),
      intervalMs,
      lookbackMs: lookback(input.lookbackMs ?? intervalMs),
      provider: requiredText(input.provider, "청구 공급자", 100),
      updatedAt: now,
      updatedBySubject: normalizedSubject,
      workspaceId: normalizedWorkspaceId,
      ...(input.authSecretReference !== undefined
        ? {
            authSecretReference: secretReference(
              input.authSecretReference,
            ),
          }
        : {}),
    };
    await this.repository.createConfiguration(record);
    return structuredClone(record);
  }

  async update(
    workspaceId: string,
    configurationId: string,
    subject: string,
    input: UpdateMonitoringProviderBillingFetchConfigurationRequest,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse> {
    if (
      input.authSecretReference === undefined &&
      input.enabled === undefined &&
      input.endpointUrl === undefined &&
      input.intervalMs === undefined &&
      input.lookbackMs === undefined
    ) {
      throw new DomainValidationError(
        "변경할 청구 fetch 설정 값을 입력해야 합니다.",
      );
    }
    const normalizedWorkspaceId = requiredText(
      workspaceId,
      "작업공간 식별자",
      200,
    );
    const normalizedConfigurationId = requiredText(
      configurationId,
      "청구 fetch 설정 식별자",
      200,
    );
    const existing = await this.repository.findConfigurationById(
      normalizedWorkspaceId,
      normalizedConfigurationId,
    );
    if (!existing) {
      throw new DomainNotFoundError(
        "청구 fetch 설정을 찾을 수 없습니다.",
      );
    }
    const normalizedSubject = requiredText(
      subject,
      "청구 fetch 설정 변경 주체",
      500,
    );
    const updated: MonitoringProviderBillingFetchConfigurationResponse = {
      ...existing,
      enabled: input.enabled ?? existing.enabled,
      endpointUrl:
        input.endpointUrl === undefined
          ? existing.endpointUrl
          : endpoint(input.endpointUrl),
      intervalMs:
        input.intervalMs === undefined
          ? existing.intervalMs
          : interval(input.intervalMs),
      lookbackMs:
        input.lookbackMs === undefined
          ? existing.lookbackMs
          : lookback(input.lookbackMs),
      updatedAt: this.dependencies.clock.now().toISOString(),
      updatedBySubject: normalizedSubject,
    };
    if (input.authSecretReference === null) {
      delete updated.authSecretReference;
    } else if (input.authSecretReference !== undefined) {
      updated.authSecretReference = secretReference(
        input.authSecretReference,
      );
    }
    await this.repository.updateConfiguration(updated);
    return structuredClone(updated);
  }

  async list(workspaceId: string) {
    return this.repository.findAllConfigurations(
      requiredText(workspaceId, "작업공간 식별자", 200),
    );
  }

  async runs(
    workspaceId: string,
    limit = 100,
    configurationId?: string,
  ) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
      throw new DomainValidationError(
        "청구 fetch 실행 조회 크기는 1~200 정수여야 합니다.",
      );
    }
    return this.repository.findRuns(
      requiredText(workspaceId, "작업공간 식별자", 200),
      limit,
      configurationId
        ? requiredText(
            configurationId,
            "청구 fetch 설정 식별자",
            200,
          )
        : undefined,
    );
  }
}

function endpoint(value: string): string {
  const normalized = requiredText(value, "청구 adapter URL", 2_048);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new DomainValidationError(
      "청구 adapter URL이 올바르지 않습니다.",
    );
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    parsed.search
  ) {
    throw new DomainValidationError(
      "청구 adapter는 인증 정보, query, fragment가 없는 HTTP(S) URL이어야 합니다.",
    );
  }
  return parsed.toString();
}

function secretReference(value: string): string {
  const normalized = requiredText(
    value,
    "청구 adapter 인증 secret 참조",
    500,
  );
  if (!/^[a-z][a-z0-9+.-]{1,31}:[^\s]+$/u.test(normalized)) {
    throw new DomainValidationError(
      "청구 adapter 인증 secret 참조 형식이 올바르지 않습니다.",
    );
  }
  return normalized;
}

function interval(value: number): number {
  return boundedInteger(
    value,
    MINIMUM_INTERVAL_MS,
    MAXIMUM_INTERVAL_MS,
    "청구 fetch 주기",
  );
}

function lookback(value: number): number {
  return boundedInteger(
    value,
    MINIMUM_INTERVAL_MS,
    MAXIMUM_LOOKBACK_MS,
    "청구 fetch 조회 기간",
  );
}

function boundedInteger(
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new DomainValidationError(
      `${label}은 ${minimum}~${maximum} 정수여야 합니다.`,
    );
  }
  return value;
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
