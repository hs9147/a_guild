import type { DetectionResponse } from "@artist-guild/contracts";
import {
  Detection,
  detectionDedupeKey,
  mergeDetectionOccurrence,
  type DetectionRepository,
  type OutboxEvent,
} from "@artist-guild/domain";

export class InMemoryDetectionRepository implements DetectionRepository {
  private readonly detections = new Map<string, DetectionResponse>();

  async authorizeIfPending(
    workspaceId: string,
    detectionId: string,
    note: string,
    reviewedAt: string,
    _event: OutboxEvent,
  ): Promise<DetectionResponse | null> {
    const snapshot = this.detections.get(detectionId);

    if (!snapshot || snapshot.workspaceId !== workspaceId) {
      return null;
    }

    const detection = Detection.restore(snapshot);
    const authorized = detection.authorizeIfPending(note, {
      now: () => new Date(reviewedAt),
    });

    if (!authorized) {
      return null;
    }

    const updated = detection.snapshot();
    this.detections.set(detectionId, updated);
    return structuredClone(updated);
  }

  async findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<DetectionResponse[]> {
    return [...this.detections.values()]
      .filter(
        (detection) =>
          detection.workspaceId === workspaceId &&
          (!workId || detection.workId === workId),
      )
      .sort(
        (left, right) =>
          right.lastSeenAt.localeCompare(left.lastSeenAt) ||
          right.id.localeCompare(left.id),
      )
      .map((detection) => structuredClone(detection));
  }

  async findPageByWorkspace(input: {
    after?: { id: string; lastSeenAt: string };
    limit: number;
    workspaceId: string;
    workId?: string;
  }): Promise<DetectionResponse[]> {
    const items = await this.findAllByWorkspace(
      input.workspaceId,
      input.workId,
    );
    const filtered = input.after
      ? items.filter(
          (item) =>
            item.lastSeenAt < input.after!.lastSeenAt ||
            (item.lastSeenAt === input.after!.lastSeenAt &&
              item.id < input.after!.id),
        )
      : items;
    return filtered.slice(0, input.limit);
  }

  async findByDedupeKey(
    workspaceId: string,
    dedupeKey: string,
  ): Promise<DetectionResponse | null> {
    const detection = [...this.detections.values()].find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        detectionDedupeKey(
          candidate.provider,
          candidate.workId,
          candidate.sourceUrl,
        ) === dedupeKey,
    );

    return detection ? structuredClone(detection) : null;
  }

  async findById(
    workspaceId: string,
    detectionId: string,
  ): Promise<DetectionResponse | null> {
    const detection = this.detections.get(detectionId);

    if (!detection || detection.workspaceId !== workspaceId) {
      return null;
    }

    return structuredClone(detection);
  }

  async recordAtomic(
    detection: Detection,
    eventFactory: (
      stored: DetectionResponse,
      created: boolean,
    ) => OutboxEvent,
  ): Promise<{ created: boolean; detection: DetectionResponse }> {
    const candidate = detection.snapshot();
    const dedupeKey = detectionDedupeKey(
      candidate.provider,
      candidate.workId,
      candidate.sourceUrl,
    );
    const existing = [...this.detections.values()].find(
      (stored) =>
        stored.workspaceId === candidate.workspaceId &&
        detectionDedupeKey(
          stored.provider,
          stored.workId,
          stored.sourceUrl,
        ) === dedupeKey,
    );
    const created = existing === undefined;
    const stored = existing
      ? mergeDetectionOccurrence(existing, candidate)
      : candidate;
    eventFactory(stored, created);
    this.detections.set(stored.id, stored);
    return { created, detection: structuredClone(stored) };
  }

  async save(detection: Detection): Promise<void> {
    const snapshot = detection.snapshot();
    this.detections.set(snapshot.id, snapshot);
  }
}
