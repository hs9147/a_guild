import { Work } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import { InMemoryWorkRepository } from "../src/index.js";

describe("InMemoryWorkRepository", () => {
  it("isolates works by workspace", async () => {
    const repository = new InMemoryWorkRepository();
    const clock = { now: () => new Date("2026-07-26T00:00:00.000Z") };

    await repository.save(
      Work.create(
        { title: "A", workspaceId: "workspace-a" },
        { clock, ids: { next: () => "work-a" } },
      ),
    );
    await repository.save(
      Work.create(
        { title: "B", workspaceId: "workspace-b" },
        { clock, ids: { next: () => "work-b" } },
      ),
    );

    await expect(repository.findAllByWorkspace("workspace-a")).resolves.toEqual([
      expect.objectContaining({ id: "work-a" }),
    ]);
  });
});
