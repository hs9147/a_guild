import {
  CaseService,
  DomainConflictError,
  MonitoringService,
  WorkService,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryWorkRepository,
} from "../src/index.js";

function createDependencies() {
  let sequence = 0;

  return {
    clock: {
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    },
    ids: {
      next: () => `id-${++sequence}`,
    },
  };
}

describe("core rights workflow", () => {
  it("deduplicates detections and creates one case after user review", async () => {
    const works = new InMemoryWorkRepository();
    const detections = new InMemoryDetectionRepository();
    const cases = new InMemoryCaseRepository();
    const dependencies = createDependencies();
    const workService = new WorkService(works, dependencies);
    const monitoring = new MonitoringService(
      works,
      detections,
      dependencies,
    );
    const caseService = new CaseService(
      works,
      detections,
      cases,
      dependencies,
    );
    const work = await workService.create({
      title: "봄의 초상",
      workspaceId: "workspace-1",
    });

    await expect(
      monitoring.record({
        matchType: "similar",
        provider: "provider-a",
        sourceUrl: "https://example.com/use",
        workId: work.id,
        workspaceId: "workspace-1",
      }),
    ).rejects.toBeInstanceOf(DomainConflictError);

    await workService.changeStatus("workspace-1", work.id, "active");
    const first = await monitoring.record({
      matchType: "similar",
      provider: "provider-a",
      sourceUrl: "https://example.com/use?utm_source=search",
      workId: work.id,
      workspaceId: "workspace-1",
    });
    const duplicate = await monitoring.record({
      matchType: "partial",
      provider: "provider-a",
      sourceUrl: "https://example.com/use",
      workId: work.id,
      workspaceId: "workspace-1",
    });

    expect(duplicate.id).toBe(first.id);
    expect(duplicate.occurrenceCount).toBe(2);
    expect(duplicate.matchType).toBe("partial");

    await expect(
      caseService.createFromDetection("workspace-1", first.id),
    ).rejects.toBeInstanceOf(DomainConflictError);

    await monitoring.review(
      "workspace-1",
      first.id,
      "suspected_infringement",
      "허가 내역 없음",
    );
    const created = await caseService.createFromDetection(
      "workspace-1",
      first.id,
    );
    const repeated = await caseService.createFromDetection(
      "workspace-1",
      first.id,
    );

    expect(repeated.id).toBe(created.id);
    expect(await caseService.list("workspace-1")).toHaveLength(1);
  });
});
