import type {
  CaseRepository,
  DetectionRepository,
  WorkRepository,
} from "@artist-guild/domain";
import type { Pool } from "pg";

import { PostgresCaseRepository } from "./postgres-case-repository.js";
import { PostgresDetectionRepository } from "./postgres-detection-repository.js";
import { PostgresWorkRepository } from "./postgres-work-repository.js";

export interface RepositorySet {
  cases: CaseRepository;
  detections: DetectionRepository;
  works: WorkRepository;
}

export function createPostgresRepositories(pool: Pool): RepositorySet {
  return {
    cases: new PostgresCaseRepository(pool),
    detections: new PostgresDetectionRepository(pool),
    works: new PostgresWorkRepository(pool),
  };
}
