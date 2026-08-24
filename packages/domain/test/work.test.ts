import { describe, expect, it } from "vitest";

import { DomainValidationError, Work } from "../src/index.js";

const dependencies = {
  clock: {
    now: () => new Date("2026-07-26T00:00:00.000Z"),
  },
  ids: {
    next: () => "work-1",
  },
};

describe("Work", () => {
  it("creates a draft work with normalized text", () => {
    const work = Work.create(
      {
        aiDisclosure: {
          classification: "ai_assisted",
          processNote: "색상 후보 탐색에만 사용",
          tools: ["Tool A", "Tool A"],
        },
        authoredAt: "2026-07-01T00:00:00.000Z",
        createdBySubject: "artist-1",
        description: "  첫 번째 작품  ",
        firstPublishedAt: "2026-07-10T00:00:00.000Z",
        publicationUrls: ["https://portfolio.example/work#image"],
        title: "  봄의 초상  ",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    expect(work.snapshot()).toMatchObject({
      aiDisclosure: {
        classification: "ai_assisted",
        declaredAt: "2026-07-26T00:00:00.000Z",
        declaredBySubject: "artist-1",
        processNote: "색상 후보 탐색에만 사용",
        tools: ["Tool A"],
      },
      description: "첫 번째 작품",
      authoredAt: "2026-07-01T00:00:00.000Z",
      createdAt: "2026-07-26T00:00:00.000Z",
      createdBySubject: "artist-1",
      currentRevisionNumber: 1,
      firstPublishedAt: "2026-07-10T00:00:00.000Z",
      id: "work-1",
      publicationUrls: ["https://portfolio.example/work"],
      revisions: [expect.objectContaining({ revisionNumber: 1 })],
      status: "draft",
      title: "봄의 초상",
      workspaceId: "workspace-1",
    });
  });

  it("preserves append-only provenance revisions", () => {
    const work = Work.create(
      {
        aiDisclosure: {
          classification: "human",
          tools: [],
        },
        authoredAt: "2026-07-01T00:00:00.000Z",
        createdBySubject: "artist-1",
        title: "초기 제목",
        workspaceId: "workspace-1",
      },
      dependencies,
    );
    const changed = work.reviseMetadata(
      {
        aiDisclosure: {
          classification: "mixed",
          processNote: "배경 일부에 AI 보조 사용",
          tools: ["Tool B"],
        },
        firstPublishedAt: "2026-07-20T00:00:00.000Z",
        publicationUrls: ["https://portfolio.example/work"],
        title: "공개 제목",
      },
      "editor-1",
      dependencies.clock,
    );

    expect(changed).toBe(true);
    expect(work.snapshot()).toMatchObject({
      aiDisclosure: {
        classification: "mixed",
        declaredBySubject: "editor-1",
      },
      createdBySubject: "artist-1",
      currentRevisionNumber: 2,
      firstPublishedAt: "2026-07-20T00:00:00.000Z",
      revisions: [
        expect.objectContaining({ revisionNumber: 1, title: "초기 제목" }),
        expect.objectContaining({
          aiDisclosure: expect.objectContaining({
            classification: "mixed",
            declaredBySubject: "editor-1",
          }),
          changedBySubject: "editor-1",
          revisionNumber: 2,
          title: "공개 제목",
        }),
      ],
    });
  });

  it("keeps the prior AI declarant when unrelated metadata changes", () => {
    const work = Work.create(
      {
        aiDisclosure: { classification: "human" },
        createdBySubject: "artist-1",
        title: "선언 시점 작품",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    work.reviseMetadata(
      { title: "제목만 변경" },
      "editor-1",
      dependencies.clock,
    );

    expect(work.snapshot()).toMatchObject({
      aiDisclosure: {
        classification: "human",
        declaredAt: "2026-07-26T00:00:00.000Z",
        declaredBySubject: "artist-1",
      },
      revisions: [
        expect.any(Object),
        expect.objectContaining({
          aiDisclosure: expect.objectContaining({
            declaredBySubject: "artist-1",
          }),
          changedBySubject: "editor-1",
        }),
      ],
    });
  });

  it("configures monitoring independently from provenance revisions", () => {
    const work = Work.create(
      {
        createdBySubject: "artist-1",
        title: "모니터링 설정 작품",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    expect(
      work.configureMonitoring(
        { enabled: false, intervalMinutes: 180 },
        "editor-1",
        dependencies.clock,
      ),
    ).toBe(true);
    expect(
      work.configureMonitoring(
        { enabled: false, intervalMinutes: 180 },
        "another-editor",
        dependencies.clock,
      ),
    ).toBe(false);
    expect(work.snapshot()).toMatchObject({
      currentRevisionNumber: 1,
      monitoringConfigurationChangedBySubject: "editor-1",
      monitoringEnabled: false,
      monitoringIntervalMinutes: 180,
    });
    expect(() =>
      work.configureMonitoring(
        { enabled: true, intervalMinutes: 59 },
        "editor-1",
        dependencies.clock,
      ),
    ).toThrow(DomainValidationError);
  });

  it("rejects future, reversed, and unsafe publication provenance", () => {
    expect(() =>
      Work.create(
        {
          authoredAt: "2026-07-20T00:00:00.000Z",
          firstPublishedAt: "2026-07-01T00:00:00.000Z",
          title: "잘못된 시각",
          workspaceId: "workspace-1",
        },
        dependencies,
      ),
    ).toThrow(DomainValidationError);
    expect(() =>
      Work.create(
        {
          publicationUrls: ["file:///private/work.png"],
          title: "잘못된 URL",
          workspaceId: "workspace-1",
        },
        dependencies,
      ),
    ).toThrow(DomainValidationError);
  });

  it("rejects an empty title", () => {
    expect(() =>
      Work.create(
        {
          title: "   ",
          workspaceId: "workspace-1",
        },
        dependencies,
      ),
    ).toThrow(DomainValidationError);
  });
});
