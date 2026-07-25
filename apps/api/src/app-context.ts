import {
  CaseService,
  MonitoringService,
  WorkService,
} from "@artist-guild/domain";
import {
  type RepositorySet,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryWorkRepository,
  RandomIdGenerator,
  SystemClock,
} from "@artist-guild/infrastructure";

export interface AppContext {
  caseService: CaseService;
  monitoringService: MonitoringService;
  workService: WorkService;
}

export interface AppContextOptions {
  repositories?: RepositorySet;
}

export function createAppContext(
  options: AppContextOptions = {},
): AppContext {
  const repositories = options.repositories ?? {
    cases: new InMemoryCaseRepository(),
    detections: new InMemoryDetectionRepository(),
    works: new InMemoryWorkRepository(),
  };
  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };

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
    workService: new WorkService(repositories.works, dependencies),
  };
}
