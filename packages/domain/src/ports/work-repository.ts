import type { WorkResponse } from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type { Work } from "../model/work.js";

export interface WorkRepository {
  findPageByWorkspace(input: { after?: { id: string; updatedAt: string }; limit: number; workspaceId: string }): Promise<WorkResponse[]>;
  findAllByWorkspace(workspaceId: string): Promise<WorkResponse[]>;
  findById(workspaceId: string, id: string): Promise<WorkResponse | null>;
  save(work: Work, events?: readonly OutboxEvent[]): Promise<void>;
}
