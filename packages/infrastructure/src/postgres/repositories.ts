import type {
  CaseRepository,
  DetectionRepository,
  WorkRepository,
  WorkspaceRepository,
  VaultFileRepository,
} from "@artist-guild/domain";
import type { Pool } from "pg";

import { PostgresCaseRepository } from "./postgres-case-repository.js";
import { PostgresDetectionRepository } from "./postgres-detection-repository.js";
import { PostgresWorkRepository } from "./postgres-work-repository.js";
import { PostgresWorkspaceRepository } from "./postgres-workspace-repository.js";
import { PostgresVaultFileRepository } from "./postgres-vault-file-repository.js";

export interface RepositorySet {
  cases: CaseRepository;
  detections: DetectionRepository;
  works: WorkRepository;
  workspaces: WorkspaceRepository;
  vaultFiles: VaultFileRepository;
}

export function createPostgresRepositories(pool: Pool): RepositorySet {
  return {
    cases: new PostgresCaseRepository(pool),
    detections: new PostgresDetectionRepository(pool),
    works: new PostgresWorkRepository(pool),
    workspaces: new PostgresWorkspaceRepository(pool),
    vaultFiles: new PostgresVaultFileRepository(pool),
  };
}
