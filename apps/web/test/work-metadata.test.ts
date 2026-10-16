import { describe, expect, it } from "vitest";
import { readWorkMetadata, localDateInput, WORK_MEDIUM_LABELS } from "../app/work-metadata";
import { vaultContentType } from "../app/vault-upload";

describe("media work form", () => {
  it("accepts an independent work without client, credits or publication", () => {
    expect(readWorkMetadata(new FormData())).toEqual({ medium: "unspecified", contributors: [], publicationUrls: [], authoredAt: null, firstPublishedAt: null });
    expect(WORK_MEDIUM_LABELS.music).toBe("음악·사운드");
  });
  it("serializes multiple credit roles, links and explicit dates", () => {
    const form = new FormData();
    form.set("medium", "music");
    form.append("contributorName", " 나래 "); form.append("contributorRole", " 작곡 ");
    form.append("contributorName", "나래"); form.append("contributorRole", "연주");
    form.set("publicationUrls", " https://music.example/first \n\nhttps://artist.example/first");
    form.set("authoredAt", "2026-01-01T09:00:00+09:00");
    expect(readWorkMetadata(form)).toMatchObject({ contributors: [{ displayName: "나래", role: "작곡" }, { displayName: "나래", role: "연주" }], publicationUrls: ["https://music.example/first", "https://artist.example/first"], authoredAt: "2026-01-01T00:00:00.000Z" });
  });
  it("rejects incomplete credits and invalid media", () => {
    const form = new FormData(); form.append("contributorName", "나래");
    expect(() => readWorkMetadata(form)).toThrow();
    form.append("contributorRole", " "); expect(() => readWorkMetadata(form)).toThrow();
    form.set("medium", "__proto__"); expect(() => readWorkMetadata(form)).toThrow();
  });
  it("round-trips a local datetime without losing seconds", () => {
    const instant = "2026-01-01T01:23:45.678Z";
    expect(new Date(localDateInput(instant)).toISOString()).toBe(instant);
    expect(localDateInput(undefined)).toBe("");
  });
  it("does not claim audio/video upload support", () => {
    expect(() => vaultContentType({ name: "music.wav", type: "audio/wav" })).toThrow();
    expect(() => vaultContentType({ name: "film.mp4", type: "video/mp4" })).toThrow();
  });
});
