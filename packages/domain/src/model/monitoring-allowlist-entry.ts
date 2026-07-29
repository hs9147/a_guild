import type {
  CreateMonitoringAllowlistEntryRequest,
  MonitoringAllowlistEntryResponse,
  UpdateMonitoringAllowlistEntryRequest,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { WorkDependencies } from "./work.js";

export interface CreateMonitoringAllowlistEntryCommand
  extends CreateMonitoringAllowlistEntryRequest {
  workspaceId: string;
}

export function updateMonitoringAllowlistEntry(
  current: MonitoringAllowlistEntryResponse,
  input: UpdateMonitoringAllowlistEntryRequest,
  dependencies: WorkDependencies,
): MonitoringAllowlistEntryResponse {
  if (
    input.domain === undefined &&
    input.includeSubdomains === undefined &&
    input.note === undefined &&
    input.workId === undefined
  ) {
    throw new DomainValidationError(
      "변경할 허용 목록 값을 입력해야 합니다.",
    );
  }

  const updated = structuredClone(current);

  if (input.domain !== undefined) {
    updated.domain = normalizeMonitoringDomain(input.domain);
  }

  if (input.includeSubdomains !== undefined) {
    updated.includeSubdomains = input.includeSubdomains;
  }

  if (input.note !== undefined) {
    const note =
      input.note === null
        ? undefined
        : optionalText(input.note, "허용 목록 메모", 2_000);

    if (note) {
      updated.note = note;
    } else {
      delete updated.note;
    }
  }

  if (input.workId !== undefined) {
    const workId =
      input.workId === null
        ? undefined
        : optionalText(input.workId, "작품 식별자", 200);

    if (workId) {
      updated.workId = workId;
    } else {
      delete updated.workId;
    }
  }

  updated.updatedAt = dependencies.clock.now().toISOString();
  return updated;
}

export function createMonitoringAllowlistEntry(
  command: CreateMonitoringAllowlistEntryCommand,
  dependencies: WorkDependencies,
): MonitoringAllowlistEntryResponse {
  const workspaceId = requiredText(
    command.workspaceId,
    "작업공간 식별자",
    200,
  );
  const workId = optionalText(
    command.workId,
    "작품 식별자",
    200,
  );
  const note = optionalText(command.note, "허용 목록 메모", 2_000);
  const now = dependencies.clock.now().toISOString();
  const entry: MonitoringAllowlistEntryResponse = {
    createdAt: now,
    domain: normalizeMonitoringDomain(command.domain),
    id: dependencies.ids.next(),
    includeSubdomains: command.includeSubdomains ?? false,
    updatedAt: now,
    workspaceId,
  };

  if (workId) {
    entry.workId = workId;
  }

  if (note) {
    entry.note = note;
  }

  return entry;
}

export function normalizeMonitoringDomain(value: string): string {
  const normalized = value.trim().toLowerCase();

  if (!normalized || normalized.includes("*")) {
    throw new DomainValidationError(
      "허용 도메인은 wildcard 없이 입력해야 합니다.",
    );
  }

  let url: URL;

  try {
    url = new URL(`http://${normalized}`);
  } catch {
    throw new DomainValidationError("허용 도메인이 올바르지 않습니다.");
  }

  const domain = url.hostname.replace(/\.$/u, "");
  const labels = domain.split(".");

  if (
    !domain ||
    domain.length > 253 ||
    labels.some(
      (label) =>
        label.length === 0 ||
        label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label),
    ) ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new DomainValidationError(
      "허용 도메인에는 호스트 이름만 입력해야 합니다.",
    );
  }

  return domain;
}

export function monitoringDomainMatches(
  candidate: string,
  entry: Pick<
    MonitoringAllowlistEntryResponse,
    "domain" | "includeSubdomains"
  >,
): boolean {
  const domain = normalizeMonitoringDomain(candidate);

  return (
    domain === entry.domain ||
    (entry.includeSubdomains &&
      domain.endsWith(`.${entry.domain}`))
  );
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
