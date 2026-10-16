import type {
  CreateWorkRequest,
  UpdateWorkMetadataRequest,
  WorkAiDisclosureInput,
  WorkAiDisclosureResponse,
  WorkResponse,
  WorkStatus,
  WorkMedium,
  WorkContributor,
} from "@artist-guild/contracts";
import { WORK_MEDIA } from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";

export interface CreateWorkCommand extends CreateWorkRequest {
  createdBySubject?: string;
  workspaceId: string;
}

export interface WorkDependencies {
  clock: Clock;
  ids: IdGenerator;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export class Work {
  private constructor(private readonly state: WorkResponse) {}

  static create(
    command: CreateWorkCommand,
    dependencies: WorkDependencies,
  ): Work {
    const now = dependencies.clock.now().toISOString();
    const title = command.title.trim();
    const workspaceId = command.workspaceId.trim();

    if (title.length === 0) {
      throw new DomainValidationError("작품 제목을 입력해야 합니다.");
    }

    if (workspaceId.length === 0) {
      throw new DomainValidationError("작업공간 식별자가 필요합니다.");
    }

    const authoredAtInput = command.authoredAt ?? command.createdAt;
    if (
      command.authoredAt &&
      command.createdAt &&
      timestamp(command.authoredAt, "창작 시각") !==
        timestamp(command.createdAt, "창작 시각")
    ) {
      throw new DomainValidationError(
        "authoredAt과 deprecated createdAt 값이 일치하지 않습니다.",
      );
    }
    const authoredAt = authoredAtInput
      ? pastTimestamp(authoredAtInput, "창작 시각", now)
      : undefined;
    const firstPublishedAt = command.firstPublishedAt
      ? pastTimestamp(command.firstPublishedAt, "최초 공개 시각", now)
      : undefined;
    validateChronology(authoredAt, firstPublishedAt);
    const createdBySubject = requiredText(
      command.createdBySubject ?? "system",
      "작품 생성 주체",
      500,
    );
    const description = normalizeOptionalText(command.description);
    const publicationUrls = normalizePublicationUrls(
      command.publicationUrls ?? [],
    );
    const aiDisclosure = normalizeAiDisclosure(
      command.aiDisclosure ?? { classification: "not_declared" },
      createdBySubject,
      now,
    );
    const monitoring = normalizeMonitoringConfiguration(
      command.monitoring ?? { enabled: false, intervalMinutes: 24 * 60 },
    );
    const state: WorkResponse = {
      medium: normalizeMedium(command.medium ?? "unspecified"),
      contributors: normalizeContributors(command.contributors ?? []),
      aiDisclosure,
      createdAt: now,
      createdBySubject,
      currentRevisionNumber: 1,
      id: dependencies.ids.next(),
      monitoringConfigurationChangedAt: now,
      monitoringConfigurationChangedBySubject: createdBySubject,
      monitoringEnabled: monitoring.enabled,
      monitoringIntervalMinutes: monitoring.intervalMinutes,
      publicationUrls,
      revisions: [],
      status: "draft",
      title,
      updatedAt: now,
      workspaceId,
    };

    if (authoredAt) state.authoredAt = authoredAt;
    if (description) {
      state.description = description;
    }
    if (firstPublishedAt) state.firstPublishedAt = firstPublishedAt;
    state.revisions.push(metadataRevision(state, 1, createdBySubject, now));

    return new Work(state);
  }

  static restore(snapshot: WorkResponse): Work {
    const restored = structuredClone(snapshot);
    restored.medium ??= "unspecified";
    restored.contributors ??= [];
    restored.monitoringEnabled ??= true;
    restored.monitoringIntervalMinutes ??= 24 * 60;
    restored.monitoringConfigurationChangedAt ??= restored.createdAt;
    restored.monitoringConfigurationChangedBySubject ??=
      restored.createdBySubject ?? "legacy-migration";
    restored.aiDisclosure ??= normalizeAiDisclosure(
      { classification: "not_declared" },
      restored.createdBySubject,
      restored.createdAt,
    );
    restored.revisions = restored.revisions.map((revision) => ({
      ...revision,
      medium: revision.medium ?? "unspecified",
      contributors: revision.contributors ?? [],
      aiDisclosure:
        revision.aiDisclosure ?? structuredClone(restored.aiDisclosure),
    }));
    return new Work(restored);
  }

  activate(clock: Clock): void {
    this.transitionTo("active", clock);
  }

  archive(clock: Clock): void {
    this.transitionTo("archived", clock);
  }

  configureMonitoring(
    input: { enabled: boolean; intervalMinutes: number },
    changedBySubject: string,
    clock: Clock,
  ): boolean {
    const normalized = normalizeMonitoringConfiguration(input);
    if (
      this.state.monitoringEnabled === normalized.enabled &&
      this.state.monitoringIntervalMinutes === normalized.intervalMinutes
    ) {
      return false;
    }
    const now = clock.now().toISOString();
    this.state.monitoringEnabled = normalized.enabled;
    this.state.monitoringIntervalMinutes = normalized.intervalMinutes;
    this.state.monitoringConfigurationChangedAt = now;
    this.state.monitoringConfigurationChangedBySubject = requiredText(
      changedBySubject,
      "모니터링 설정 변경 주체",
      500,
    );
    this.state.updatedAt = now;
    return true;
  }

  reviseMetadata(
    input: UpdateWorkMetadataRequest,
    changedBySubject: string,
    clock: Clock,
  ): boolean {
    const now = clock.now().toISOString();
    const next = this.snapshot();
    if (input.medium !== undefined) next.medium = normalizeMedium(input.medium);
    if (input.contributors !== undefined) {
      next.contributors = normalizeContributors(input.contributors);
    }
    if (input.title !== undefined) {
      next.title = requiredText(input.title, "작품 제목", 200);
    }
    if (input.description !== undefined) {
      const description = normalizeOptionalText(input.description ?? undefined);
      if (description) next.description = description;
      else delete next.description;
    }
    if (input.authoredAt !== undefined) {
      if (input.authoredAt === null) delete next.authoredAt;
      else next.authoredAt = pastTimestamp(input.authoredAt, "창작 시각", now);
    }
    if (input.firstPublishedAt !== undefined) {
      if (input.firstPublishedAt === null) delete next.firstPublishedAt;
      else {
        next.firstPublishedAt = pastTimestamp(
          input.firstPublishedAt,
          "최초 공개 시각",
          now,
        );
      }
    }
    if (input.publicationUrls !== undefined) {
      next.publicationUrls = normalizePublicationUrls(input.publicationUrls);
    }
    if (input.aiDisclosure !== undefined) {
      next.aiDisclosure = normalizeAiDisclosure(
        input.aiDisclosure,
        requiredText(changedBySubject, "작품 변경 주체", 500),
        now,
      );
    }
    validateChronology(next.authoredAt, next.firstPublishedAt);
    if (sameMetadata(this.state, next)) return false;

    this.state.title = next.title;
    this.state.medium = next.medium;
    this.state.contributors = next.contributors;
    this.state.publicationUrls = next.publicationUrls;
    this.state.aiDisclosure = next.aiDisclosure;
    copyOptional(next, this.state, "description");
    copyOptional(next, this.state, "authoredAt");
    copyOptional(next, this.state, "firstPublishedAt");
    this.state.currentRevisionNumber += 1;
    this.state.updatedAt = now;
    this.state.revisions.push(
      metadataRevision(
        this.state,
        this.state.currentRevisionNumber,
        requiredText(changedBySubject, "작품 변경 주체", 500),
        now,
      ),
    );
    return true;
  }

  snapshot(): WorkResponse {
    return structuredClone(this.state);
  }

  private transitionTo(status: WorkStatus, clock: Clock): void {
    if (this.state.status === status) {
      return;
    }

    const allowedTransitions: Record<WorkStatus, WorkStatus[]> = {
      active: ["archived"],
      archived: ["active"],
      draft: ["active", "archived"],
    };

    if (!allowedTransitions[this.state.status].includes(status)) {
      throw new DomainConflictError(
        `${this.state.status} 작품을 ${status} 상태로 변경할 수 없습니다.`,
      );
    }

    this.state.status = status;
    this.state.updatedAt = clock.now().toISOString();
  }
}

function normalizeOptionalText(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized && normalized.length > 0 ? normalized : undefined;
}

function normalizeMonitoringConfiguration(input: {
  enabled: boolean;
  intervalMinutes: number;
}): { enabled: boolean; intervalMinutes: number } {
  if (
    !Number.isSafeInteger(input.intervalMinutes) ||
    input.intervalMinutes < 60 ||
    input.intervalMinutes > 30 * 24 * 60
  ) {
    throw new DomainValidationError(
      "모니터링 주기는 60~43200분 정수여야 합니다.",
    );
  }
  return {
    enabled: input.enabled,
    intervalMinutes: input.intervalMinutes,
  };
}

function metadataRevision(
  work: WorkResponse,
  revisionNumber: number,
  changedBySubject: string,
  changedAt: string,
): WorkResponse["revisions"][number] {
  return {
    aiDisclosure: structuredClone(work.aiDisclosure),
    medium: work.medium,
    contributors: structuredClone(work.contributors),
    changedAt,
    changedBySubject,
    publicationUrls: [...work.publicationUrls],
    revisionNumber,
    title: work.title,
    ...(work.authoredAt ? { authoredAt: work.authoredAt } : {}),
    ...(work.description ? { description: work.description } : {}),
    ...(work.firstPublishedAt
      ? { firstPublishedAt: work.firstPublishedAt }
      : {}),
  };
}

function normalizePublicationUrls(values: readonly string[]): string[] {
  if (values.length > 20) {
    throw new DomainValidationError("공개 URL은 최대 20개까지 등록할 수 있습니다.");
  }
  const normalized = values.map((value) => {
    const raw = value.trim();
    if (!raw || raw.length > 4_096) {
      throw new DomainValidationError("공개 URL이 올바르지 않습니다.");
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new DomainValidationError("공개 URL이 올바르지 않습니다.");
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password
    ) {
      throw new DomainValidationError("공개 URL은 인증 정보 없는 HTTP(S) 주소여야 합니다.");
    }
    parsed.hash = "";
    if (
      (parsed.protocol === "http:" && parsed.port === "80") ||
      (parsed.protocol === "https:" && parsed.port === "443")
    ) {
      parsed.port = "";
    }
    return parsed.toString();
  });
  return [...new Set(normalized)];
}

function pastTimestamp(value: string, field: string, now: string): string {
  const normalized = timestamp(value, field);
  if (normalized > now) {
    throw new DomainValidationError(`${field}은 미래일 수 없습니다.`);
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return parsed.toISOString();
}

function validateChronology(
  authoredAt: string | undefined,
  firstPublishedAt: string | undefined,
): void {
  if (authoredAt && firstPublishedAt && firstPublishedAt < authoredAt) {
    throw new DomainValidationError(
      "최초 공개 시각은 창작 시각보다 빠를 수 없습니다.",
    );
  }
}

function requiredText(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return normalized;
}

function sameMetadata(left: WorkResponse, right: WorkResponse): boolean {
  return (
    left.medium === right.medium &&
    JSON.stringify(left.contributors) === JSON.stringify(right.contributors) &&
    JSON.stringify(left.aiDisclosure) === JSON.stringify(right.aiDisclosure) &&
    left.title === right.title &&
    left.description === right.description &&
    left.authoredAt === right.authoredAt &&
    left.firstPublishedAt === right.firstPublishedAt &&
    left.publicationUrls.length === right.publicationUrls.length &&
    left.publicationUrls.every(
      (url, index) => url === right.publicationUrls[index],
    )
  );
}

function normalizeMedium(value: WorkMedium): WorkMedium {
  if (!WORK_MEDIA.includes(value)) {
    throw new DomainValidationError("지원하지 않는 작품 매체입니다.");
  }
  return value;
}

function normalizeContributors(values: WorkContributor[]): WorkContributor[] {
  if (!Array.isArray(values) || values.length > 50) {
    throw new DomainValidationError("참여 크레딧은 최대 50개까지 기록할 수 있습니다.");
  }
  return values.map((value) => {
    if (!value || typeof value.displayName !== "string" || typeof value.role !== "string") {
      throw new DomainValidationError("참여자의 표시명과 역할이 필요합니다.");
    }
    return {
      displayName: requiredText(value.displayName, "참여자 표시명", 200),
      role: requiredText(value.role, "참여 역할", 100),
    };
  });
}

function normalizeAiDisclosure(
  input: WorkAiDisclosureInput,
  declaredBySubject: string,
  declaredAt: string,
): WorkAiDisclosureResponse {
  const allowed = new Set([
    "ai_assisted",
    "ai_generated",
    "human",
    "mixed",
    "not_declared",
  ]);
  if (!allowed.has(input.classification)) {
    throw new DomainValidationError("AI 관련 자기신고 구분이 올바르지 않습니다.");
  }
  const tools = (input.tools ?? []).map((value) =>
    requiredText(value, "AI 사용 도구", 100),
  );
  if (tools.length > 20) {
    throw new DomainValidationError("AI 사용 도구는 최대 20개까지 입력할 수 있습니다.");
  }
  const uniqueTools = [...new Set(tools)];
  const processNote = normalizeOptionalText(input.processNote ?? undefined);
  if (processNote && processNote.length > 2_000) {
    throw new DomainValidationError("AI 작업 과정 설명은 2,000자 이하여야 합니다.");
  }
  return {
    classification: input.classification,
    declaredAt,
    declaredBySubject,
    tools: uniqueTools,
    ...(processNote ? { processNote } : {}),
  };
}

function copyOptional(
  source: WorkResponse,
  target: WorkResponse,
  key: "authoredAt" | "description" | "firstPublishedAt",
): void {
  const value = source[key];
  if (value) target[key] = value;
  else delete target[key];
}
