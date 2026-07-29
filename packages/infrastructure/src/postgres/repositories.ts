import type {
  CaseRepository,
  DetectionRepository,
  MonitoringAllowlistRepository,
  MonitoringProviderBillingRepository,
  MonitoringProviderCallRepository,
  MonitoringRunQueryRepository,
  MonitoringRunRepository,
  WorkRepository,
  WorkspaceRepository,
  VaultFileRepository,
} from "@artist-guild/domain";
import type { Pool } from "pg";

import { PostgresCaseRepository } from "./postgres-case-repository.js";
import { PostgresDetectionRepository } from "./postgres-detection-repository.js";
import { PostgresMonitoringAllowlistRepository } from "./postgres-monitoring-allowlist-repository.js";
import { PostgresMonitoringProviderBillingRepository } from "./postgres-monitoring-provider-billing-repository.js";
import { PostgresMonitoringProviderCallRepository } from "./postgres-monitoring-provider-call-repository.js";
import { PostgresMonitoringRunRepository } from "./postgres-monitoring-run-repository.js";
import { PostgresWorkRepository } from "./postgres-work-repository.js";
import { PostgresWorkspaceRepository } from "./postgres-workspace-repository.js";
import { PostgresVaultFileRepository } from "./postgres-vault-file-repository.js";

export interface RepositorySet {
  cases: CaseRepository;
  detections: DetectionRepository;
  monitoringAllowlist: MonitoringAllowlistRepository;
  monitoringProviderBilling: MonitoringProviderBillingRepository;
  monitoringProviderCalls: MonitoringProviderCallRepository;
  monitoringRuns: MonitoringRunRepository & MonitoringRunQueryRepository;
  works: WorkRepository;
  workspaces: WorkspaceRepository;
  vaultFiles: VaultFileRepository;
}

export function createPostgresRepositories(pool: Pool): RepositorySet {
  return {
    cases: new PostgresCaseRepository(pool),
    detections: new PostgresDetectionRepository(pool),
    monitoringAllowlist:
      new PostgresMonitoringAllowlistRepository(pool),
    monitoringProviderBilling:
      new PostgresMonitoringProviderBillingRepository(pool),
    monitoringProviderCalls:
      new PostgresMonitoringProviderCallRepository(pool),
    monitoringRuns: new PostgresMonitoringRunRepository(pool),
    works: new PostgresWorkRepository(pool),
    workspaces: new PostgresWorkspaceRepository(pool),
    vaultFiles: new PostgresVaultFileRepository(pool),
  };
}
