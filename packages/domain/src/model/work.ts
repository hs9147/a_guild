import type {
  CreateWorkRequest,
  UpdateWorkMetadataRequest,
  WorkResponse,
  WorkStatus,
} from "@artist-guild/contracts";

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
    const state: WorkResponse = {
      createdAt: now,
      createdBySubject,
      currentRevisionNumber: 1,
      id: dependencies.ids.next(),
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
    return new Work(structuredClone(snapshot));
  }

  activate(clock: Clock): void {
    this.transitionTo("active", clock);
  }

  archive(clock: Clock): void {
    this.transitionTo("archived", clock);
  }

  reviseMetadata(
    input: UpdateWorkMetadataRequest,
    changedBySubject: string,
    clock: Clock,
  ): boolean {
    const now = clock.now().toISOString();
    const next = this.snapshot();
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
    validateChronology(next.authoredAt, next.firstPublishedAt);
    if (sameMetadata(this.state, next)) return false;

    this.state.title = next.title;
    this.state.publicationUrls = next.publicationUrls;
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

function metadataRevision(
  work: WorkResponse,
  revisionNumber: number,
  changedBySubject: string,
  changedAt: string,
): WorkResponse["revisions"][number] {
  return {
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

function copyOptional(
  source: WorkResponse,
  target: WorkResponse,
  key: "authoredAt" | "description" | "firstPublishedAt",
): void {
  const value = source[key];
  if (value) target[key] = value;
  else delete target[key];
}
