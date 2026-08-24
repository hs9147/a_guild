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

  it("records normalized counterparty details and an immutable terminal resolution", () => {
    const dependencies = createDependencies();
    const rightsCase = RightsCase.create(
      {
        counterparty: {
          email: "RIGHTS@PLATFORM.EXAMPLE",
          platform: "Example Market",
        },
        detectionId: "detection-1",
        subjectUrl: "https://example.com/use",
        title: "사건",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    rightsCase.updateDetails(
      {
        counterparty: {
          contactUrl: "https://platform.example/contact",
          email: "rights@platform.example",
          name: "권리 담당자",
          platform: "Example Market",
        },
      },
      "case-owner",
      dependencies,
    );
    expect(() =>
      rightsCase.updateDetails(
        { resolution: { outcome: "삭제 완료", reason: "권리 침해 확인" } },
        "case-owner",
        dependencies,
      ),
    ).toThrow(DomainConflictError);
    rightsCase.transitionTo("reviewing", undefined, dependencies);
    rightsCase.transitionTo("resolved", undefined, dependencies);
    rightsCase.updateDetails(
      { resolution: { outcome: "삭제 완료", reason: "권리 침해 확인" } },
      "case-owner",
      dependencies,
    );

    expect(rightsCase.snapshot()).toMatchObject({
      counterparty: {
        contactUrl: "https://platform.example/contact",
        email: "rights@platform.example",
        name: "권리 담당자",
        platform: "Example Market",
      },
      resolution: {
        outcome: "삭제 완료",
        reason: "권리 침해 확인",
        recordedBySubject: "case-owner",
      },
      status: "resolved",
      timeline: expect.arrayContaining([
        expect.objectContaining({
          note: "상대방 연락처 변경",
          type: "details_updated",
        }),
        expect.objectContaining({
          note: "종료 사유와 결과 확정",
          type: "details_updated",
        }),
      ]),
    });
    expect(() =>
      rightsCase.updateDetails(
        { resolution: { outcome: "합의", reason: "다른 사유" } },
        "case-owner",
        dependencies,
      ),
    ).toThrow(DomainConflictError);
  });
});
