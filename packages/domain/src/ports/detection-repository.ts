import type { DetectionResponse } from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type { Detection } from "../model/detection.js";

export interface DetectionRepository {
  authorizeIfPending(
    workspaceId: string,
    detectionId: string,
    note: string,
    reviewedAt: string,
    event: OutboxEvent,
  ): Promise<DetectionResponse | null>;
  findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<DetectionResponse[]>;
  findByDedupeKey(
    workspaceId: string,
    dedupeKey: string,
  ): Promise<DetectionResponse | null>;
  findById(
    workspaceId: string,
    detectionId: string,
  ): Promise<DetectionResponse | null>;
  save(
    detection: Detection,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
