import {
  CaseService,
  MonitoringService,
  WorkService,
} from "@artist-guild/domain";
import {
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

export function createAppContext(): AppContext {
  const works = new InMemoryWorkRepository();
  const detections = new InMemoryDetectionRepository();
  const cases = new InMemoryCaseRepository();
  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };

  return {
    caseService: new CaseService(
      works,
      detections,
      cases,
      dependencies,
    ),
    monitoringService: new MonitoringService(
      works,
      detections,
      dependencies,
    ),
    workService: new WorkService(works, dependencies),
  };
}
