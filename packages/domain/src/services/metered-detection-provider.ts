import { DomainValidationError } from "../errors.js";
import {
  normalizeMonitoringProviderPricingSnapshot,
  normalizeMonitoringProviderRequestId,
  type MonitoringProviderCallRecord,
  type MonitoringProviderPricingSnapshot,
} from "../model/monitoring-provider-call.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  DetectionProvider,
  DetectionProviderAsset,
  DetectionProviderAssetDescriptor,
  DetectionProviderMatch,
  DetectionProviderSearchContext,
} from "../ports/detection-provider.js";
import type { MonitoringProviderCallRepository } from "../ports/monitoring-provider-call-repository.js";

export interface MeteredDetectionProviderOptions {
  pricing?: MonitoringProviderPricingSnapshot;
  requestedUnits: number;
  unitType: string;
}

export class MeteredDetectionProvider implements DetectionProvider {
  private readonly requestedUnits: number;
  private readonly pricing: MonitoringProviderPricingSnapshot | undefined;
  private readonly unitType: string;

  constructor(
    private readonly provider: DetectionProvider,
    private readonly calls: MonitoringProviderCallRepository,
    private readonly dependencies: WorkDependencies,
    options: MeteredDetectionProviderOptions,
  ) {
    if (
      !Number.isSafeInteger(options.requestedUnits) ||
      options.requestedUnits <= 0
    ) {
      throw new DomainValidationError(
        "공급자 요청 단위는 양의 정수여야 합니다.",
      );
    }

    const unitType = options.unitType.trim();

    if (!unitType || unitType.length > 100) {
      throw new DomainValidationError(
        "공급자 요청 단위 유형은 1~100자여야 합니다.",
      );
    }

    this.requestedUnits = options.requestedUnits;
    this.pricing = options.pricing
      ? normalizeMonitoringProviderPricingSnapshot(options.pricing)
      : undefined;
    this.unitType = unitType;
  }

  get id(): string {
    return this.provider.id;
  }

  supports(asset: DetectionProviderAssetDescriptor): boolean {
    return this.provider.supports(asset);
  }

  async search(
    asset: DetectionProviderAsset,
    context?: DetectionProviderSearchContext,
  ): Promise<readonly DetectionProviderMatch[]> {
    const normalized = requiredContext(context);
    const startedAt = this.dependencies.clock.now().toISOString();
    const call: MonitoringProviderCallRecord = {
      ...(this.pricing ?? {}),
      id: this.dependencies.ids.next(),
      monitoringRunId: normalized.monitoringRunId,
      provider: this.provider.id,
      requestedUnits: this.requestedUnits,
      startedAt,
      status: "started",
      unitType: this.unitType,
      updatedAt: startedAt,
      workId: normalized.workId,
      workspaceId: normalized.workspaceId,
    };

    await this.calls.start(call);
    let providerRequestId: string | undefined;

    try {
      const matches = await this.provider.search(asset, {
        ...normalized,
        onProviderRequestId: (value) => {
          const reported = normalizeMonitoringProviderRequestId(value);

          if (
            providerRequestId !== undefined &&
            providerRequestId !== reported
          ) {
            throw new DomainValidationError(
              "한 공급자 호출에서 서로 다른 요청 식별자가 보고되었습니다.",
            );
          }

          providerRequestId = reported;
        },
        requestCorrelationId: call.id,
      });
      const finishedAt = this.dependencies.clock.now().toISOString();

      await this.calls.finish(normalized.workspaceId, call.id, {
        finishedAt,
        ...(providerRequestId ? { providerRequestId } : {}),
        status: "succeeded",
        updatedAt: finishedAt,
      });
      return matches;
    } catch (error) {
      const finishedAt = this.dependencies.clock.now().toISOString();
      const reportedProviderRequestId =
        providerRequestId ?? providerRequestIdFromError(error);

      await this.calls.finish(normalized.workspaceId, call.id, {
        errorCode: "provider_call_failed",
        finishedAt,
        ...(reportedProviderRequestId
          ? { providerRequestId: reportedProviderRequestId }
          : {}),
        status: "failed",
        updatedAt: finishedAt,
      });
      throw error;
    }
  }
}

export class DetectionProviderCallError extends Error {
  readonly providerRequestId: string | undefined;

  constructor(
    message: string,
    options: ErrorOptions & { providerRequestId?: string } = {},
  ) {
    super(message, options);
    this.name = "DetectionProviderCallError";
    this.providerRequestId = options.providerRequestId
      ? normalizeMonitoringProviderRequestId(options.providerRequestId)
      : undefined;
  }
}

function providerRequestIdFromError(error: unknown): string | undefined {
  return error instanceof DetectionProviderCallError
    ? error.providerRequestId
    : undefined;
}

function requiredContext(
  context: DetectionProviderSearchContext | undefined,
): Required<
  Pick<
    DetectionProviderSearchContext,
    "monitoringRunId" | "workId" | "workspaceId"
  >
> {
  const workspaceId = context?.workspaceId.trim();
  const workId = context?.workId.trim();
  const monitoringRunId = context?.monitoringRunId?.trim();

  if (!workspaceId || !workId || !monitoringRunId) {
    throw new DomainValidationError(
      "사용량을 기록할 모니터링 실행 문맥이 필요합니다.",
    );
  }

  return {
    monitoringRunId,
    workId,
    workspaceId,
  };
}
