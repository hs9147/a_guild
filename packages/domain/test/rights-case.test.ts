import { describe, expect, it } from "vitest";

import {
  DomainConflictError,
  RightsCase,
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

describe("RightsCase", () => {
  it("records valid transitions in an append-only timeline", () => {
    const dependencies = createDependencies();
    const rightsCase = RightsCase.create(
      {
        detectionId: "detection-1",
        note: "사용자 확인",
        subjectUrl: "https://example.com/use",
        title: "봄의 초상 무단 사용 의심",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    rightsCase.transitionTo("reviewing", "원본 대조 시작", dependencies);
    rightsCase.transitionTo(
      "contact_prepared",
      "출처 표기 요청 준비",
      dependencies,
    );

    expect(rightsCase.snapshot()).toMatchObject({
      status: "contact_prepared",
      timeline: [
        { note: "사용자 확인", toStatus: "new", type: "created" },
        {
          fromStatus: "new",
          note: "원본 대조 시작",
          toStatus: "reviewing",
        },
        {
          fromStatus: "reviewing",
          toStatus: "contact_prepared",
        },
      ],
    });
  });

  it("rejects unsafe state skipping", () => {
    const dependencies = createDependencies();
    const rightsCase = RightsCase.create(
      {
        detectionId: "detection-1",
        subjectUrl: "https://example.com/use",
        title: "사건",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    expect(() =>
      rightsCase.transitionTo("sent", undefined, dependencies),
    ).toThrow(DomainConflictError);
  });
});
