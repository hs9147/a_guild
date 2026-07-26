import {
  CaseService,
  MonitoringService,
  WorkService,
  WorkspaceService,
  VaultService,
  type VaultObjectStore,
  type VaultServiceOptions,
} from "@artist-guild/domain";
import {
  type RepositorySet,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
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
  monitoringService: MonitoringService;
  workspaceAccess: WorkspaceAccess;
  workspaceService: WorkspaceService;
  workService: WorkService;
  vaultService: VaultService;
}

export interface AppContextOptions {
  authenticator?: RequestAuthenticator;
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

  return {
    caseService: new CaseService(
      repositories.works,
      repositories.detections,
      repositories.cases,
      dependencies,
    ),
    monitoringService: new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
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
