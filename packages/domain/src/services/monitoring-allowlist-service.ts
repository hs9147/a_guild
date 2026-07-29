import type {
  MonitoringAllowlistEntryResponse,
  UpdateMonitoringAllowlistEntryRequest,
} from "@artist-guild/contracts";

import {
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import {
  createMonitoringAllowlistEntry,
  monitoringDomainMatches,
  normalizeMonitoringDomain,
  updateMonitoringAllowlistEntry,
  type CreateMonitoringAllowlistEntryCommand,
} from "../model/monitoring-allowlist-entry.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  MonitoringAllowlistRepository,
  SaveMonitoringAllowlistEntryResult,
} from "../ports/monitoring-allowlist-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";

export class MonitoringAllowlistService {
  constructor(
    private readonly entries: MonitoringAllowlistRepository,
    private readonly works: WorkRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async create(
    command: CreateMonitoringAllowlistEntryCommand,
  ): Promise<SaveMonitoringAllowlistEntryResult> {
    const entry = createMonitoringAllowlistEntry(
      command,
      this.dependencies,
    );

    if (entry.workId) {
      const work = await this.works.findById(
        entry.workspaceId,
        entry.workId,
      );

      if (!work) {
        throw new DomainNotFoundError(
          "허용 목록을 적용할 작품을 찾을 수 없습니다.",
        );
      }
    }

    return this.entries.save(entry);
  }

  list(
    workspaceId: string,
    workId?: string,
  ): Promise<MonitoringAllowlistEntryResponse[]> {
    return this.entries.findAll(
      required(workspaceId, "작업공간 식별자"),
      workId?.trim() || undefined,
    );
  }

  async match(
    workspaceId: string,
    workId: string,
    candidateDomain: string,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    const normalizedDomain =
      normalizeMonitoringDomain(candidateDomain);
    const entries = await this.entries.findAll(
      required(workspaceId, "작업공간 식별자"),
      required(workId, "작품 식별자"),
    );

    return (
      entries
        .filter((entry) =>
          monitoringDomainMatches(normalizedDomain, entry),
        )
        .sort(compareSpecificity)[0] ?? null
    );
  }

  async remove(
    workspaceId: string,
    entryId: string,
  ): Promise<void> {
    const deleted = await this.entries.delete(
      required(workspaceId, "작업공간 식별자"),
      required(entryId, "허용 목록 식별자"),
    );

    if (!deleted) {
      throw new DomainNotFoundError(
        "허용 목록 항목을 찾을 수 없습니다.",
      );
    }
  }

  async update(
    workspaceId: string,
    entryId: string,
    input: UpdateMonitoringAllowlistEntryRequest,
  ): Promise<MonitoringAllowlistEntryResponse> {
    const normalizedWorkspaceId = required(
      workspaceId,
      "작업공간 식별자",
    );
    const normalizedEntryId = required(
      entryId,
      "허용 목록 식별자",
    );
    const current = await this.entries.findById(
      normalizedWorkspaceId,
      normalizedEntryId,
    );

    if (!current) {
      throw new DomainNotFoundError(
        "허용 목록 항목을 찾을 수 없습니다.",
      );
    }

    const updated = updateMonitoringAllowlistEntry(
      current,
      input,
      this.dependencies,
    );

    if (updated.workId) {
      const work = await this.works.findById(
        updated.workspaceId,
        updated.workId,
      );

      if (!work) {
        throw new DomainNotFoundError(
          "허용 목록을 적용할 작품을 찾을 수 없습니다.",
        );
      }
    }

    const saved = await this.entries.update(updated);

    if (!saved) {
      throw new DomainNotFoundError(
        "허용 목록 항목을 찾을 수 없습니다.",
      );
    }

    return saved;
  }
}

function compareSpecificity(
  left: MonitoringAllowlistEntryResponse,
  right: MonitoringAllowlistEntryResponse,
): number {
  const scope =
    Number(Boolean(right.workId)) - Number(Boolean(left.workId));

  if (scope !== 0) {
    return scope;
  }

  const length = right.domain.length - left.domain.length;

  if (length !== 0) {
    return length;
  }

  return (
    Number(left.includeSubdomains) -
    Number(right.includeSubdomains)
  );
}

function required(value: string, label: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new DomainValidationError(`${label}가 필요합니다.`);
  }

  return normalized;
}
