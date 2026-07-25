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
        description: "  첫 번째 작품  ",
        title: "  봄의 초상  ",
        workspaceId: "workspace-1",
      },
      dependencies,
    );

    expect(work.snapshot()).toMatchObject({
      description: "첫 번째 작품",
      id: "work-1",
      status: "draft",
      title: "봄의 초상",
      workspaceId: "workspace-1",
    });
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
