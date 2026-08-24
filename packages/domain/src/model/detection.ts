import type {
  DetectionMatchType,
  DetectionResponse,
  DetectionReviewStatus,
  RecordDetectionRequest,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import type { Clock, IdGenerator } from "./work.js";

export interface RecordDetectionCommand extends RecordDetectionRequest {
  workspaceId: string;
}

export interface DetectionDependencies {
  clock: Clock;
  ids: IdGenerator;
}

export class Detection {
  private constructor(private readonly state: DetectionResponse) {}

  static create(
    command: RecordDetectionCommand,
    dependencies: DetectionDependencies,
  ): Detection {
    const now = dependencies.clock.now().toISOString();
    const provider = command.provider.trim();
    const workspaceId = command.workspaceId.trim();
    const workId = command.workId.trim();

    if (provider.length === 0) {
      throw new DomainValidationError("탐지 공급자 식별자가 필요합니다.");
    }

    if (workspaceId.length === 0 || workId.length === 0) {
      throw new DomainValidationError("작품과 작업공간 식별자가 필요합니다.");
    }

    validateProviderScore(command.providerScore);
    const sourceUrl = normalizeDetectionUrl(command.sourceUrl);
    const detectedAt = command.detectedAt
      ? parseTimestamp(command.detectedAt, "탐지 시각")
      : now;
    const state: DetectionResponse = {
      createdAt: now,
      detectedAt,
      domain: new URL(sourceUrl).hostname,
      firstSeenAt: now,
      id: dependencies.ids.next(),
      lastSeenAt: now,
      matchType: command.matchType,
      occurrenceCount: 1,
      provider,
      reviewStatus: "pending",
      sourceUrl,
      updatedAt: now,
      workId,
      workspaceId,
    };

    assignOptionalDetectionFields(state, command);
    return new Detection(state);
  }

  static restore(snapshot: DetectionResponse): Detection {
    return new Detection(structuredClone(snapshot));
  }

  recordOccurrence(
    command: RecordDetectionCommand,
    clock: Clock,
  ): void {
    validateProviderScore(command.providerScore);
    const now = clock.now().toISOString();

    this.state.lastSeenAt = now;
    this.state.occurrenceCount += 1;
    this.state.updatedAt = now;

    if (
      matchTypePriority(command.matchType) >
      matchTypePriority(this.state.matchType)
    ) {
      this.state.matchType = command.matchType;
    }

    assignOptionalDetectionFields(this.state, command);
  }

  authorizeIfPending(note: string, clock: Clock): boolean {
    if (this.state.reviewStatus !== "pending") {
      return false;
    }

    this.review("authorized", note, clock);
    return true;
  }

  review(
    status: Exclude<DetectionReviewStatus, "pending">,
    note: string | undefined,
    clock: Clock,
  ): void {
    const now = clock.now().toISOString();
    const normalizedNote = normalizeOptionalText(note);

    this.state.reviewStatus = status;
    this.state.reviewedAt = now;
    this.state.updatedAt = now;

    if (normalizedNote) {
      this.state.reviewNote = normalizedNote;
    } else {
      delete this.state.reviewNote;
    }
  }

  snapshot(): DetectionResponse {
    return structuredClone(this.state);
  }
}

export function mergeDetectionOccurrence(
  existing: DetectionResponse,
  occurrence: DetectionResponse,
): DetectionResponse {
  const merged = structuredClone(existing);
  merged.lastSeenAt = laterTimestamp(
    existing.lastSeenAt,
    occurrence.lastSeenAt,
  );
  merged.updatedAt = laterTimestamp(
    existing.updatedAt,
    occurrence.updatedAt,
  );
  merged.occurrenceCount = existing.occurrenceCount + 1;

  if (
    matchTypePriority(occurrence.matchType) >
    matchTypePriority(existing.matchType)
  ) {
    merged.matchType = occurrence.matchType;
  }

  assignOptionalResponseField(merged, occurrence, "fingerprint");
  assignOptionalResponseField(merged, occurrence, "imageUrl");
  assignOptionalResponseField(merged, occurrence, "providerResultId");
  if (occurrence.providerScore !== undefined) {
    merged.providerScore = occurrence.providerScore;
  }

  if (
    existing.reviewStatus === "pending" &&
    occurrence.reviewStatus === "authorized"
  ) {
    merged.reviewStatus = occurrence.reviewStatus;
    if (occurrence.reviewedAt) merged.reviewedAt = occurrence.reviewedAt;
    if (occurrence.reviewNote) merged.reviewNote = occurrence.reviewNote;
  }

  return merged;
}

export function detectionDedupeKey(
  provider: string,
  workId: string,
  sourceUrl: string,
): string {
  return `${provider.trim().toLowerCase()}:${workId}:${normalizeDetectionUrl(sourceUrl)}`;
}

export function normalizeDetectionUrl(value: string): string {
  let url: URL;

  try {
    url = new URL(value.trim());
  } catch {
    throw new DomainValidationError("탐지 URL이 올바르지 않습니다.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new DomainValidationError("탐지 URL은 HTTP 또는 HTTPS여야 합니다.");
  }

  if (url.username || url.password) {
    throw new DomainValidationError("인증 정보가 포함된 URL은 허용하지 않습니다.");
  }

  url.hash = "";

  for (const key of [...url.searchParams.keys()]) {
    const normalizedKey = key.toLowerCase();

    if (
      normalizedKey.startsWith("utm_") ||
      TRACKING_PARAMETERS.has(normalizedKey)
    ) {
      url.searchParams.delete(key);
    }
  }

  url.searchParams.sort();
  return url.toString();
}

const TRACKING_PARAMETERS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
]);

function assignOptionalDetectionFields(
  target: DetectionResponse,
  command: RecordDetectionRequest,
): void {
  const fingerprint = normalizeOptionalText(command.fingerprint);
  const imageUrl = command.imageUrl
    ? normalizeDetectionUrl(command.imageUrl)
    : undefined;
  const providerResultId = normalizeOptionalText(command.providerResultId);

  if (fingerprint) {
    target.fingerprint = fingerprint;
  }

  if (imageUrl) {
    target.imageUrl = imageUrl;
  }

  if (providerResultId) {
    target.providerResultId = providerResultId;
  }

  if (command.providerScore !== undefined) {
    target.providerScore = command.providerScore;
  }
}

function matchTypePriority(matchType: DetectionMatchType): number {
  return {
    exact: 3,
    partial: 2,
    similar: 1,
  }[matchType];
}

function assignOptionalResponseField(
  target: DetectionResponse,
  source: DetectionResponse,
  key: "fingerprint" | "imageUrl" | "providerResultId",
): void {
  const value = source[key];
  if (value !== undefined) target[key] = value;
}

function laterTimestamp(left: string, right: string): string {
  return left >= right ? left : right;
}

function normalizeOptionalText(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized && normalized.length > 0 ? normalized : undefined;
}

function parseTimestamp(value: string, label: string): string {
  const timestamp = new Date(value);

  if (Number.isNaN(timestamp.getTime())) {
    throw new DomainValidationError(`${label}이 올바르지 않습니다.`);
  }

  return timestamp.toISOString();
}

function validateProviderScore(value: number | undefined): void {
  if (value !== undefined && !Number.isFinite(value)) {
    throw new DomainValidationError("탐지 공급자 점수가 올바르지 않습니다.");
  }
}
