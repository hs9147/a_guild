import type {
  CaseTimelineEvent,
  RightsCaseResponse,
  RightsCaseStatus,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainValidationError } from "../errors.js";
import type { Clock, IdGenerator } from "./work.js";

export interface CreateRightsCaseCommand {
  detectionId: string;
  note?: string;
  subjectUrl: string;
  title: string;
  workId: string;
  workspaceId: string;
}

export interface RightsCaseDependencies {
  clock: Clock;
  ids: IdGenerator;
}

export class RightsCase {
  private constructor(private readonly state: RightsCaseResponse) {}

  static create(
    command: CreateRightsCaseCommand,
    dependencies: RightsCaseDependencies,
  ): RightsCase {
    const title = command.title.trim();
    const now = dependencies.clock.now().toISOString();

    if (title.length === 0) {
      throw new DomainValidationError("사건 제목이 필요합니다.");
    }

    const event = createTimelineEvent(
      "created",
      "new",
      undefined,
      command.note,
      now,
      dependencies.ids,
    );

    return new RightsCase({
      createdAt: now,
      detectionId: command.detectionId,
      id: dependencies.ids.next(),
      status: "new",
      subjectUrl: command.subjectUrl,
      timeline: [event],
      title,
      updatedAt: now,
      workId: command.workId,
      workspaceId: command.workspaceId,
    });
  }

  static restore(snapshot: RightsCaseResponse): RightsCase {
    return new RightsCase(structuredClone(snapshot));
  }

  transitionTo(
    status: RightsCaseStatus,
    note: string | undefined,
    dependencies: RightsCaseDependencies,
  ): void {
    if (this.state.status === status) {
      return;
    }

    if (!ALLOWED_TRANSITIONS[this.state.status].includes(status)) {
      throw new DomainConflictError(
        `${this.state.status} 사건을 ${status} 상태로 변경할 수 없습니다.`,
      );
    }

    const previousStatus = this.state.status;
    const now = dependencies.clock.now().toISOString();
    this.state.status = status;
    this.state.updatedAt = now;
    this.state.timeline.push(
      createTimelineEvent(
        "status_changed",
        status,
        previousStatus,
        note,
        now,
        dependencies.ids,
      ),
    );
  }

  snapshot(): RightsCaseResponse {
    return structuredClone(this.state);
  }
}

const ALLOWED_TRANSITIONS: Record<RightsCaseStatus, RightsCaseStatus[]> = {
  closed_no_action: [],
  contact_prepared: ["reviewing", "sent", "closed_no_action"],
  new: ["reviewing", "closed_no_action"],
  resolved: [],
  reviewing: ["contact_prepared", "resolved", "closed_no_action"],
  sent: ["waiting", "resolved"],
  waiting: ["contact_prepared", "resolved"],
};

function createTimelineEvent(
  type: CaseTimelineEvent["type"],
  toStatus: RightsCaseStatus,
  fromStatus: RightsCaseStatus | undefined,
  note: string | undefined,
  at: string,
  ids: IdGenerator,
): CaseTimelineEvent {
  const event: CaseTimelineEvent = {
    at,
    id: ids.next(),
    toStatus,
    type,
  };
  const normalizedNote = note?.trim();

  if (fromStatus) {
    event.fromStatus = fromStatus;
  }

  if (normalizedNote) {
    event.note = normalizedNote;
  }

  return event;
}
