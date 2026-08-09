import { createHash } from "node:crypto";

import type {
  ImportMonitoringProviderBillingExportResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  MonitoringProviderBillingExportProvider,
  MonitoringProviderBillingSourceStore,
} from "../ports/monitoring-provider-billing-export-provider.js";
import { MonitoringProviderBillingFetchError as BillingFetchError } from "../ports/monitoring-provider-billing-export-provider.js";
import type { MonitoringProviderBillingSourceRepository } from "../ports/monitoring-provider-billing-source-repository.js";
import type { WorkspaceRepository } from "../ports/workspace-repository.js";
import type { MonitoringProviderBillingImportService } from "./monitoring-provider-billing-import-service.js";

const DEFAULT_MAXIMUM_SOURCE_BYTES = 10 * 1024 * 1024;

export interface FetchMonitoringProviderBillingInput {
  periodEndedAt: string;
  periodStartedAt: string;
  workspaceId: string;
}

export interface FetchMonitoringProviderBillingResult
  extends ImportMonitoringProviderBillingExportResponse {
  sourceContentType: string;
  sourceObjectKey: string;
  sourceSizeBytes: number;
}

export interface MonitoringProviderBillingFetchServiceOptions {
  maximumSourceBytes?: number;
  systemSubject?: string;
}

export class MonitoringProviderBillingFetchService {
  private readonly maximumSourceBytes: number;
  private readonly providerName: string;
  private readonly systemSubject: string;

  constructor(
    private readonly imports: Pick<
      MonitoringProviderBillingImportService,
      "importExport"
    >,
    private readonly provider: MonitoringProviderBillingExportProvider,
    private readonly sourceStore: MonitoringProviderBillingSourceStore,
    private readonly sources: MonitoringProviderBillingSourceRepository,
    private readonly workspaces: Pick<WorkspaceRepository, "findById">,
    private readonly dependencies: Pick<WorkDependencies, "clock">,
    options: MonitoringProviderBillingFetchServiceOptions = {},
  ) {
    this.providerName = requiredText(
      this.provider.providerId,
      "청구 공급자",
      100,
    );
    this.maximumSourceBytes = boundedInteger(
      options.maximumSourceBytes,
      DEFAULT_MAXIMUM_SOURCE_BYTES,
      1,
      100 * 1024 * 1024,
      "청구 원문 최대 크기",
    );
    this.systemSubject = requiredText(
      options.systemSubject ??
        `system:monitoring-billing-fetch:${this.providerName}`,
      "청구 fetch 시스템 주체",
      500,
    );
  }

  get providerId(): string {
    return this.providerName;
  }

  async fetch(
    input: FetchMonitoringProviderBillingInput,
  ): Promise<FetchMonitoringProviderBillingResult> {
    const workspaceId = requiredText(
      input.workspaceId,
      "작업공간 식별자",
      200,
    );
    const periodStartedAt = timestamp(
      input.periodStartedAt,
      "청구 fetch 기간 시작 시각",
    );
    const periodEndedAt = timestamp(
      input.periodEndedAt,
      "청구 fetch 기간 종료 시각",
    );
    if (periodStartedAt > periodEndedAt) {
      throw new DomainValidationError(
        "청구 fetch 기간 시작 시각은 종료 시각보다 늦을 수 없습니다.",
      );
    }
    const workspace = await this.workspaces.findById(workspaceId);
    if (!workspace) {
      throw new BillingFetchError(
        "workspace_not_found",
        "청구 fetch 대상 작업공간을 찾을 수 없습니다.",
      );
    }
    if (workspace.status !== "active") {
      throw new BillingFetchError(
        "workspace_inactive",
        "활성 작업공간만 청구 export를 가져올 수 있습니다.",
      );
    }

    const exported = await this.provider.fetch({
      periodEndedAt,
      periodStartedAt,
      workspaceId,
    });
    if (
      timestamp(exported.periodStartedAt, "공급자 청구 기간 시작 시각") !==
        periodStartedAt ||
      timestamp(exported.periodEndedAt, "공급자 청구 기간 종료 시각") !==
        periodEndedAt
    ) {
      throw new DomainValidationError(
        "공급자 청구 export 기간이 요청 기간과 일치하지 않습니다.",
      );
    }
    if (
      !(exported.sourceBytes instanceof Uint8Array) ||
      exported.sourceBytes.byteLength < 1 ||
      exported.sourceBytes.byteLength > this.maximumSourceBytes
    ) {
      throw new DomainValidationError(
        `청구 원문은 1~${this.maximumSourceBytes}바이트여야 합니다.`,
      );
    }
    const sourceContentType = contentType(exported.sourceContentType);
    const sourceReference = requiredText(
      exported.sourceReference,
      "공급자 청구 원문 참조",
      500,
    );
    const sourceSha256 = createHash("sha256")
      .update(exported.sourceBytes)
      .digest("hex");
    const imported = await this.imports.importExport(
      workspaceId,
      this.systemSubject,
      {
        periodEndedAt,
        periodStartedAt,
        provider: this.providerName,
        rows: exported.rows,
        sourceReference,
        sourceSha256,
      },
    );
    const sourceObjectKey = requiredText(
      await this.sourceStore.store({
        bytes: exported.sourceBytes,
        contentType: sourceContentType,
        provider: this.providerName,
        sha256: sourceSha256,
        sourceReference,
        workspaceId,
      }),
      "청구 원문 객체 키",
      2_000,
    );
    const source = {
      archivedAt: this.dependencies.clock.now().toISOString(),
      contentType: sourceContentType,
      importId: imported.record.id,
      objectKey: sourceObjectKey,
      sha256: sourceSha256,
      sizeBytes: exported.sourceBytes.byteLength,
      workspaceId,
    };
    const savedSource = await this.sources.save(source);
    if (
      !savedSource.created &&
      (savedSource.record.importId !== source.importId ||
        savedSource.record.workspaceId !== source.workspaceId ||
        savedSource.record.contentType !== source.contentType ||
        savedSource.record.objectKey !== source.objectKey ||
        savedSource.record.sha256 !== source.sha256 ||
        savedSource.record.sizeBytes !== source.sizeBytes)
    ) {
      throw new DomainConflictError(
        "청구 import에 다른 원문 보관 기록이 이미 연결되어 있습니다.",
      );
    }

    return {
      created: imported.created,
      import: imported.record,
      rows: imported.rows,
      sourceContentType,
      sourceObjectKey,
      sourceSizeBytes: exported.sourceBytes.byteLength,
    };
  }
}

function contentType(value: string): string {
  const normalized = requiredText(value, "청구 원문 content type", 200)
    .toLowerCase();
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:\s*;[^\r\n]*)?$/u.test(normalized)) {
    throw new DomainValidationError(
      "청구 원문 content type이 올바르지 않습니다.",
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

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  const normalized = value ?? fallback;
  if (
    !Number.isSafeInteger(normalized) ||
    normalized < minimum ||
    normalized > maximum
  ) {
    throw new DomainValidationError(
      `${label}는 ${minimum}~${maximum} 정수여야 합니다.`,
    );
  }
  return normalized;
}
