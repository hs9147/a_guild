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
        authoredAt: "2026-07-01T00:00:00.000Z",
        createdBySubject: "artist-1",
        title: "초기 제목",
        workspaceId: "workspace-1",
      },
      dependencies,
    );
    const changed = work.reviseMetadata(
      {
        firstPublishedAt: "2026-07-20T00:00:00.000Z",
        publicationUrls: ["https://portfolio.example/work"],
        title: "공개 제목",
      },
      "editor-1",
      dependencies.clock,
    );

    expect(changed).toBe(true);
    expect(work.snapshot()).toMatchObject({
      createdBySubject: "artist-1",
      currentRevisionNumber: 2,
      firstPublishedAt: "2026-07-20T00:00:00.000Z",
      revisions: [
        expect.objectContaining({ revisionNumber: 1, title: "초기 제목" }),
        expect.objectContaining({
          changedBySubject: "editor-1",
          revisionNumber: 2,
          title: "공개 제목",
        }),
      ],
    });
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
