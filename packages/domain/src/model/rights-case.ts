import type {
  CaseCounterparty,
  CaseResolutionRecord,
  CaseTimelineEvent,
  RightsCaseResponse,
  RightsCaseStatus,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainValidationError } from "../errors.js";
import type { Clock, IdGenerator } from "./work.js";

export interface CreateRightsCaseCommand {
  counterparty?: CaseCounterparty;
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
      ...(command.counterparty
        ? { counterparty: normalizeCounterparty(command.counterparty) }
        : {}),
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

  updateDetails(
    input: {
      counterparty?: CaseCounterparty | null;
      resolution?: Pick<CaseResolutionRecord, "outcome" | "reason">;
    },
    updatedBySubject: string,
    dependencies: RightsCaseDependencies,
  ): boolean {
    const next = this.snapshot();
    const changed: string[] = [];

    if (input.counterparty !== undefined) {
      if (input.counterparty === null) {
        if (next.counterparty) {
          delete next.counterparty;
          changed.push("상대방 연락처 삭제");
        }
      } else {
        const counterparty = normalizeCounterparty(input.counterparty);
        if (!sameCounterparty(next.counterparty, counterparty)) {
          next.counterparty = counterparty;
          changed.push("상대방 연락처 변경");
        }
      }
    }

    if (input.resolution !== undefined) {
      if (next.status !== "resolved" && next.status !== "closed_no_action") {
        throw new DomainConflictError(
          "종료된 사건에만 종료 사유와 결과를 기록할 수 있습니다.",
        );
      }
      const resolution = {
        outcome: requiredText(input.resolution.outcome, "종료 결과", 2_000),
        reason: requiredText(input.resolution.reason, "종료 사유", 500),
      };
      if (next.resolution) {
        if (
          next.resolution.outcome !== resolution.outcome ||
          next.resolution.reason !== resolution.reason
        ) {
          throw new DomainConflictError(
            "확정된 사건 종료 기록은 변경할 수 없습니다.",
          );
        }
      } else {
        const now = dependencies.clock.now().toISOString();
        next.resolution = {
          ...resolution,
          recordedAt: now,
          recordedBySubject: requiredText(
            updatedBySubject,
            "종료 기록 주체",
            500,
          ),
        };
        changed.push("종료 사유와 결과 확정");
      }
    }

    if (changed.length === 0) {
      return false;
    }

    const now = dependencies.clock.now().toISOString();
    if (next.counterparty) this.state.counterparty = next.counterparty;
    else delete this.state.counterparty;
    if (next.resolution) this.state.resolution = next.resolution;
    this.state.updatedAt = now;
    this.state.timeline.push(
      createTimelineEvent(
        "details_updated",
        this.state.status,
        undefined,
        changed.join(", "),
        now,
        dependencies.ids,
      ),
    );
    return true;
  }

  snapshot(): RightsCaseResponse {
    return structuredClone(this.state);
  }
}

function normalizeCounterparty(input: CaseCounterparty): CaseCounterparty {
  const counterparty: CaseCounterparty = {};
  const name = optionalText(input.name, "상대방 이름", 200);
  const platform = optionalText(input.platform, "플랫폼", 200);
  const email = optionalText(input.email, "상대방 이메일", 320)?.toLowerCase();
  const contactUrl = optionalText(input.contactUrl, "연락처 URL", 4_096);

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new DomainValidationError("상대방 이메일이 올바르지 않습니다.");
  }
  if (contactUrl) {
    let parsed: URL;
    try {
      parsed = new URL(contactUrl);
    } catch {
      throw new DomainValidationError("연락처 URL이 올바르지 않습니다.");
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password
    ) {
      throw new DomainValidationError(
        "연락처 URL은 인증 정보 없는 HTTP(S) 주소여야 합니다.",
      );
    }
    counterparty.contactUrl = parsed.toString();
  }
  if (email) counterparty.email = email;
  if (name) counterparty.name = name;
  if (platform) counterparty.platform = platform;
  if (Object.keys(counterparty).length === 0) {
    throw new DomainValidationError("상대방 또는 플랫폼 연락처가 필요합니다.");
  }
  return counterparty;
}

function sameCounterparty(
  left: CaseCounterparty | undefined,
  right: CaseCounterparty,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function optionalText(
  value: string | undefined,
  label: string,
  maximumLength: number,
): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximumLength) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
}

function requiredText(
  value: string,
  label: string,
  maximumLength: number,
): string {
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximumLength) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }
  return normalized;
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
