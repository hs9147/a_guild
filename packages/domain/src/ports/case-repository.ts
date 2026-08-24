import type { RightsCaseResponse } from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type { RightsCase } from "../model/rights-case.js";

export interface CaseRepository {
  findAllByWorkspace(workspaceId: string): Promise<RightsCaseResponse[]>;
  findPageByWorkspace(input: {
    after?: { id: string; updatedAt: string };
    limit: number;
    workspaceId: string;
  }): Promise<RightsCaseResponse[]>;
  findByDetectionId(
    workspaceId: string,
    detectionId: string,
  ): Promise<RightsCaseResponse | null>;
  findById(
    workspaceId: string,
    caseId: string,
  ): Promise<RightsCaseResponse | null>;
  save(
    rightsCase: RightsCase,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
