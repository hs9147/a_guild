import {
  CaseService,
  MonitoringAllowlistService,
  MonitoringRunQueryService,
  MonitoringService,
  WorkService,
  WorkspaceService,
  VaultService,
  type MonitoringRunQueryRepository,
  type VaultObjectStore,
  type VaultServiceOptions,
} from "@artist-guild/domain";
import {
  type RepositorySet,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryMonitoringAllowlistRepository,
  InMemoryMonitoringRunQueryRepository,
  InMemoryWorkRepository,
  InMemoryWorkspaceRepository,
  InMemoryVaultFileRepository,
  InMemoryVaultObjectStore,
  RandomIdGenerator,
  SystemClock,
} from "@artist-guild/infrastructure";

import type { RequestAuthenticator } from "./auth/oidc-authenticator.js";
import { WorkspaceAccess } from "./auth/workspace-access.js";

export interface AppContext {
  caseService: CaseService;
  monitoringAllowlistService: MonitoringAllowlistService;
  monitoringRunQueryService: MonitoringRunQueryService;
  monitoringService: MonitoringService;
  workspaceAccess: WorkspaceAccess;
  workspaceService: WorkspaceService;
  workService: WorkService;
  vaultService: VaultService;
}

export interface AppContextOptions {
  authenticator?: RequestAuthenticator;
  monitoringRunQueryRepository?: MonitoringRunQueryRepository;
  repositories?: RepositorySet;
  vaultObjectStore?: VaultObjectStore;
  vaultOptions?: VaultServiceOptions;
}

export function createAppContext(
  options: AppContextOptions = {},
): AppContext {
  const repositories = options.repositories ?? {
    cases: new InMemoryCaseRepository(),
    detections: new InMemoryDetectionRepository(),
    monitoringAllowlist:
      new InMemoryMonitoringAllowlistRepository(),
    monitoringRuns: new InMemoryMonitoringRunQueryRepository(),
    works: new InMemoryWorkRepository(),
    workspaces: new InMemoryWorkspaceRepository(),
    vaultFiles: new InMemoryVaultFileRepository(),
  };
  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };

  const workspaceService = new WorkspaceService(
    repositories.workspaces,
    dependencies,
  );
  const vaultObjectStore =
    options.vaultObjectStore ?? new InMemoryVaultObjectStore();
  const monitoringAllowlistService =
    new MonitoringAllowlistService(
      repositories.monitoringAllowlist,
      repositories.works,
      dependencies,
    );

  return {
    caseService: new CaseService(
      repositories.works,
      repositories.detections,
      repositories.cases,
      dependencies,
    ),
    monitoringAllowlistService,
    monitoringRunQueryService: new MonitoringRunQueryService(
      options.monitoringRunQueryRepository ??
        repositories.monitoringRuns,
      dependencies.clock,
    ),
    monitoringService: new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
      monitoringAllowlistService,
    ),
    workspaceAccess: new WorkspaceAccess(
      workspaceService,
      options.authenticator,
    ),
    workspaceService,
    workService: new WorkService(repositories.works, dependencies),
    vaultService: new VaultService(
      repositories.works,
      repositories.vaultFiles,
      vaultObjectStore,
      dependencies,
      options.vaultOptions,
    ),
  };
}
