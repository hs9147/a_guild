import type {
  ListWorkspaceSubscriptionRevisionsResponse,
  SubscriptionProviderWebhookRequest,
  SubscriptionProviderWebhookResponse,
  SubscriptionLimits,
  WorkspaceSubscriptionResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  SubscriptionRecord,
  SubscriptionRepository,
} from "../ports/subscription-repository.js";

export interface WorkEntitlementPolicy {
  assertCanCreateWork(workspaceId: string, subject: string): Promise<void>;
  assertMonitoringConfiguration(
    workspaceId: string,
    intervalMinutes: number,
    subject: string,
  ): Promise<void>;
}

export class SubscriptionService implements WorkEntitlementPolicy {
  constructor(
    private readonly repository: SubscriptionRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async get(
    workspaceId: string,
    subject = "system",
  ): Promise<WorkspaceSubscriptionResponse> {
    const subscription = await this.getOrCreateFree(workspaceId, subject);
    const now = this.dependencies.clock.now();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    ).toISOString();
    return {
      ...subscription,
      usage: await this.repository.getUsage(
        workspaceId,
        monthStart,
        now.toISOString(),
      ),
    };
  }

  async listRevisions(
    workspaceId: string,
    subject = "system",
  ): Promise<ListWorkspaceSubscriptionRevisionsResponse> {
    await this.getOrCreateFree(workspaceId, subject);
    return {
      items: await this.repository.findRevisions(workspaceId),
    };
  }

  async processProviderWebhook(
    provider: string,
    payload: SubscriptionProviderWebhookRequest,
    payloadSha256: string,
  ): Promise<SubscriptionProviderWebhookResponse> {
    const normalized = {
      ...normalizeProviderEvent(
        provider,
        payload,
        payloadSha256,
        this.dependencies.clock.now(),
      ),
      outboxEventId: requiredText(
        this.dependencies.ids.next(),
        "구독 변경 이벤트 ID",
        500,
      ),
    };
    await this.getOrCreateFree(
      normalized.workspaceId,
      `subscription-webhook:${normalized.provider}`,
    );
    const result = await this.repository.applyProviderEvent(normalized);
    return {
      outcome: result.outcome,
      subscription: await this.get(
        normalized.workspaceId,
        `subscription-webhook:${normalized.provider}`,
      ),
    };
  }

  async assertCanCreateWork(
    workspaceId: string,
    subject: string,
  ): Promise<void> {
    const current = await this.get(workspaceId, subject);
    if (!isEntitled(current.status)) {
      throw new DomainConflictError("활성 구독이 없어 작품을 추가할 수 없습니다.");
    }
    if (
      current.limits.maxWorks !== undefined &&
      current.usage.workCount >= current.limits.maxWorks
    ) {
      throw new DomainConflictError("구독 플랜의 작품 수 한도에 도달했습니다.");
    }
  }

  async assertMonitoringConfiguration(
    workspaceId: string,
    intervalMinutes: number,
    subject: string,
  ): Promise<void> {
    const current = await this.get(workspaceId, subject);
    if (!isEntitled(current.status)) {
      throw new DomainConflictError("활성 구독이 없어 모니터링을 설정할 수 없습니다.");
    }
    if (intervalMinutes < current.limits.minimumMonitoringIntervalMinutes) {
      throw new DomainConflictError(
        `현재 플랜의 최소 모니터링 주기는 ${current.limits.minimumMonitoringIntervalMinutes}분입니다.`,
      );
    }
  }

  private async getOrCreateFree(
    workspaceId: string,
    subject: string,
  ): Promise<SubscriptionRecord> {
    const existing = await this.repository.findByWorkspace(workspaceId);
    if (existing) return existing;
    const now = this.dependencies.clock.now().toISOString();
    const record: SubscriptionRecord = {
      changedBySubject: subject,
      currentRevisionNumber: 1,
      effectiveAt: now,
      limits: freeLimits(),
      plan: "free",
      status: "active",
      updatedAt: now,
      workspaceId,
    };
    await this.repository.save(record);
    return (await this.repository.findByWorkspace(workspaceId)) ?? record;
  }
}

function normalizeProviderEvent(
  provider: string,
  payload: SubscriptionProviderWebhookRequest,
  payloadSha256: string,
  now: Date,
) {
  const occurredAt = requiredTimestamp(payload.occurredAt, "구독 이벤트 발생 시각");
  if (Date.parse(occurredAt) > now.getTime() + 5 * 60_000) {
    throw new DomainValidationError(
      "구독 이벤트 발생 시각이 허용된 미래 오차를 초과했습니다.",
    );
  }
  return {
    eventId: requiredText(payload.eventId, "구독 공급자 이벤트 ID", 500),
    limits: normalizedLimits(payload.limits),
    occurredAt,
    payloadSha256: sha256(payloadSha256),
    plan: payload.plan,
    provider: requiredText(provider, "구독 공급자", 100),
    providerCustomerId: requiredText(
      payload.providerCustomerId,
      "구독 공급자 고객 ID",
      500,
    ),
    providerSubscriptionId: requiredText(
      payload.providerSubscriptionId,
      "구독 공급자 구독 ID",
      500,
    ),
    receivedAt: now.toISOString(),
    status: payload.status,
    workspaceId: requiredText(payload.workspaceId, "작업공간 ID", 200),
  };
}

function normalizedLimits(input: SubscriptionLimits): SubscriptionLimits {
  const limits: SubscriptionLimits = {
    minimumMonitoringIntervalMinutes: integerInRange(
      input.minimumMonitoringIntervalMinutes,
      60,
      43_200,
      "최소 모니터링 주기",
    ),
  };
  if (input.maxWorks !== undefined) {
    limits.maxWorks = integerInRange(
      input.maxWorks,
      1,
      Number.MAX_SAFE_INTEGER,
      "작품 수 한도",
    );
  }
  if (input.maxStorageBytes !== undefined) {
    limits.maxStorageBytes = integerInRange(
      input.maxStorageBytes,
      1,
      Number.MAX_SAFE_INTEGER,
      "저장량 한도",
    );
  }
  if (input.maxMonthlyMonitoringRuns !== undefined) {
    limits.maxMonthlyMonitoringRuns = integerInRange(
      input.maxMonthlyMonitoringRuns,
      0,
      Number.MAX_SAFE_INTEGER,
      "월 모니터링 실행 한도",
    );
  }
  return limits;
}

function integerInRange(
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return value;
}

function requiredText(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function requiredTimestamp(value: string, label: string): string {
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return new Date(milliseconds).toISOString();
}

function sha256(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError("구독 webhook payload SHA-256이 올바르지 않습니다.");
  }
  return normalized;
}

function freeLimits(): SubscriptionLimits {
  return {
    maxMonthlyMonitoringRuns: 30,
    maxStorageBytes: 1024 * 1024 * 1024,
    maxWorks: 3,
    minimumMonitoringIntervalMinutes: 24 * 60,
  };
}

function isEntitled(status: SubscriptionRecord["status"]): boolean {
  return status === "active" || status === "trialing";
}
