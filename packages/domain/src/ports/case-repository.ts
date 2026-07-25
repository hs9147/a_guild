import type { RightsCaseResponse } from "@artist-guild/contracts";

import type { RightsCase } from "../model/rights-case.js";

export interface CaseRepository {
  findAllByWorkspace(workspaceId: string): Promise<RightsCaseResponse[]>;
  findByDetectionId(
    workspaceId: string,
    detectionId: string,
  ): Promise<RightsCaseResponse | null>;
  findById(
    workspaceId: string,
    caseId: string,
  ): Promise<RightsCaseResponse | null>;
  save(rightsCase: RightsCase): Promise<void>;
}
