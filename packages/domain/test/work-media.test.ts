import { describe, expect, it } from "vitest";
import type { WorkMedium, WorkResponse } from "@artist-guild/contracts";
import { Work, DomainValidationError } from "../src/index.js";

const dependencies = { clock: { now: () => new Date("2026-10-03T00:00:00Z") }, ids: { next: () => "independent-work" } };
const create = (medium?: WorkMedium) => Work.create({ title: "독립 작품", workspaceId: "artist", createdBySubject: "registrar", ...(medium ? { medium } : {}) }, dependencies);

describe("independent media works", () => {
  it("needs no client, project, credit or license and opts out of monitoring", () => {
    expect(create().snapshot()).toMatchObject({ medium: "unspecified", contributors: [], monitoringEnabled: false, createdBySubject: "registrar", status: "draft" });
    expect(create("music").snapshot().revisions[0]).toMatchObject({ medium: "music", contributors: [] });
  });

  it("preserves credit revisions without inferring ownership or contributor identity", () => {
    const work = create("music");
    const contributors = [{ displayName: "  나래 ", role: " 작곡 " }, { displayName: "나래", role: "연주" }];
    expect(work.reviseMetadata({ contributors }, "editor", dependencies.clock)).toBe(true);
    contributors[0]!.displayName = "mutated input";
    const snapshot = work.snapshot();
    expect(snapshot.contributors).toEqual([{ displayName: "나래", role: "작곡" }, { displayName: "나래", role: "연주" }]);
    expect(snapshot.createdBySubject).toBe("registrar");
    expect(snapshot.revisions[0]!.contributors).toEqual([]);
    expect(snapshot.revisions[1]).toMatchObject({ changedBySubject: "editor", medium: "music", contributors: snapshot.contributors });
    expect(work.reviseMetadata({ contributors: snapshot.contributors }, "editor", dependencies.clock)).toBe(false);
    work.reviseMetadata({ medium: "mixed", contributors: [] }, "editor", dependencies.clock);
    expect(work.snapshot().revisions[1]!.contributors).toHaveLength(2);
    expect(work.snapshot()).toMatchObject({ medium: "mixed", contributors: [], currentRevisionNumber: 3 });
  });

  it.each([
    { medium: "unknown" as WorkMedium },
    { contributors: [{ displayName: " ", role: "작곡" }] },
    { contributors: [{ displayName: "작가", role: " " }] },
    { contributors: [{ displayName: "x".repeat(201), role: "작곡" }] },
    { contributors: [{ displayName: "작가", role: "x".repeat(101) }] },
    { contributors: Array.from({ length: 51 }, () => ({ displayName: "작가", role: "연주" })) },
  ])("rejects invalid metadata without a partial revision: %j", (input) => {
    const work = create("design");
    expect(() => work.reviseMetadata(input, "editor", dependencies.clock)).toThrow(DomainValidationError);
    expect(work.snapshot().currentRevisionNumber).toBe(1);
  });

  it("restores old snapshots as unknown, preserves old monitoring and never backfills credits", () => {
    const snapshot = create().snapshot();
    const legacy = { ...snapshot, monitoringEnabled: true } as Partial<WorkResponse>;
    delete legacy.medium; delete legacy.contributors;
    const revision = legacy.revisions![0]! as Partial<WorkResponse["revisions"][number]>;
    delete revision.medium; delete revision.contributors;
    const work = Work.restore(legacy as WorkResponse);
    expect(work.snapshot()).toMatchObject({ medium: "unspecified", contributors: [], monitoringEnabled: true });
    work.reviseMetadata({ contributors: [{ displayName: "뮤지션", role: "작곡" }] }, "editor", dependencies.clock);
    expect(work.snapshot().revisions[0]).toMatchObject({ medium: "unspecified", contributors: [] });
  });
});
