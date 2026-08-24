import type { DetectionResponse } from "@artist-guild/contracts";

import { DomainNotFoundError } from "../errors.js";
import { detectionDedupeKey } from "../model/detection.js";
import type { MonitoringRunSkipReason } from "../model/monitoring-run.js";
import type {
  DetectionProvider,
  DetectionProviderMatch,
} from "../ports/detection-provider.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";
import type { WorkRepository } from "../ports/work-repository.js";
import type { MonitoringService } from "./monitoring-service.js";

export type WorkMonitoringSkipReason = MonitoringRunSkipReason;

export type WorkMonitoringResult =
  | {
      derivativeFileId: string;
      matchesReceived: number;
      provider: string;
      recorded: number;
      status: "completed";
    }
  | {
      provider: string;
      reason: WorkMonitoringSkipReason;
      status: "skipped";
    };

export class WorkMonitoringService {
  constructor(
    private readonly works: WorkRepository,
    private readonly files: VaultFileRepository,
    private readonly publicObjects: VaultObjectStore,
    private readonly provider: DetectionProvider,
    private readonly monitoring: Pick<MonitoringService, "record">,
  ) {}

  get providerId(): string {
    return this.provider.id;
  }

  async monitor(
    workspaceId: string,
    workId: string,
    monitoringRunId?: string,
  ): Promise<WorkMonitoringResult> {
    const work = await this.works.findById(workspaceId, workId);

    if (!work) {
      throw new DomainNotFoundError(
        "모니터링 대상 작품을 찾을 수 없습니다.",
      );
    }

    if (work.status !== "active") {
      return {
        provider: this.provider.id,
        reason: "work_not_active",
        status: "skipped",
      };
    }

    const files = await this.files.findAllByWork(
      workspaceId,
      workId,
    );
    const derivative = files
      .filter(
        (file) =>
          file.fileKind === "source" &&
          file.status === "available" &&
          (file.visibility ?? "monitoring") !== "private",
      )
      .sort(
        (left, right) =>
          right.versionNumber - left.versionNumber,
      )[0];

    if (!derivative) {
      return {
        provider: this.provider.id,
        reason: "derivative_unavailable",
        status: "skipped",
      };
    }

    if (
      !derivative.derivativeObjectKey ||
      !derivative.derivativeContentType ||
      !derivative.derivativeSizeBytes
    ) {
      throw new Error(
        "available Vault 파일의 파생본 저장 정보가 없습니다.",
      );
    }

    if (
      !this.provider.supports({
        contentType: derivative.derivativeContentType,
        sizeBytes: derivative.derivativeSizeBytes,
      })
    ) {
      return {
        provider: this.provider.id,
        reason: "derivative_unsupported",
        status: "skipped",
      };
    }

    const body = await this.publicObjects.readObject(
      derivative.derivativeObjectKey,
    );
    const matches = await this.provider.search({
      body,
      contentType: derivative.derivativeContentType,
    }, {
      ...(monitoringRunId ? { monitoringRunId } : {}),
      workId,
      workspaceId,
    });
    const uniqueMatches = deduplicateMatches(
      this.provider.id,
      workId,
      matches,
    );
    const recorded: DetectionResponse[] = [];

    for (const match of uniqueMatches) {
      recorded.push(
        await this.monitoring.record({
          ...match,
          provider: this.provider.id,
          workId,
          workspaceId,
        }),
      );
    }

    return {
      derivativeFileId: derivative.id,
      matchesReceived: matches.length,
      provider: this.provider.id,
      recorded: recorded.length,
      status: "completed",
    };
  }
}

function deduplicateMatches(
  provider: string,
  workId: string,
  matches: readonly DetectionProviderMatch[],
): DetectionProviderMatch[] {
  const unique = new Map<string, DetectionProviderMatch>();

  for (const match of matches) {
    const key = detectionDedupeKey(
      provider,
      workId,
      match.sourceUrl,
    );
    const existing = unique.get(key);

    if (
      !existing ||
      matchTypePriority(match.matchType) >
        matchTypePriority(existing.matchType)
    ) {
      unique.set(key, match);
    }
  }

  return [...unique.values()];
}

function matchTypePriority(
  matchType: DetectionProviderMatch["matchType"],
): number {
  return {
    exact: 3,
    partial: 2,
    similar: 1,
  }[matchType];
}
