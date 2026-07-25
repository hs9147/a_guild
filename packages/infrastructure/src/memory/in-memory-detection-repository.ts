import type { DetectionResponse } from "@artist-guild/contracts";
import {
  detectionDedupeKey,
  type Detection,
  type DetectionRepository,
} from "@artist-guild/domain";

export class InMemoryDetectionRepository implements DetectionRepository {
  private readonly detections = new Map<string, DetectionResponse>();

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
      .sort((left, right) =>
        right.lastSeenAt.localeCompare(left.lastSeenAt),
      )
      .map((detection) => structuredClone(detection));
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

  async save(detection: Detection): Promise<void> {
    const snapshot = detection.snapshot();
    this.detections.set(snapshot.id, snapshot);
  }
}
