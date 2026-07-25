import type {
  CreateWorkRequest,
  WorkResponse,
  WorkStatus,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";

export interface CreateWorkCommand extends CreateWorkRequest {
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

    const createdAt = command.createdAt
      ? new Date(command.createdAt).toISOString()
      : now;
    const description = normalizeOptionalText(command.description);
    const state: WorkResponse = {
      createdAt,
      id: dependencies.ids.next(),
      status: "draft",
      title,
      updatedAt: now,
      workspaceId,
    };

    if (description) {
      state.description = description;
    }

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
