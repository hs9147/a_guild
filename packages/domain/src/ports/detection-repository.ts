import type { DetectionResponse } from "@artist-guild/contracts";

import type { Detection } from "../model/detection.js";

export interface DetectionRepository {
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
  save(detection: Detection): Promise<void>;
}
