import { describe, expect, it } from "vitest";

import {
  Detection,
  DomainValidationError,
  normalizeDetectionUrl,
} from "../src/index.js";

const dependencies = {
  clock: {
    now: () => new Date("2026-07-26T00:00:00.000Z"),
  },
  ids: {
    next: () => "detection-1",
  },
};

describe("Detection", () => {
  it("normalizes tracking URLs and records repeated sightings", () => {
    const command = {
      matchType: "similar" as const,
      provider: "provider-a",
      sourceUrl:
        "https://Example.com/gallery/item?utm_source=mail&b=2&a=1#preview",
      workId: "work-1",
      workspaceId: "workspace-1",
    };
    const detection = Detection.create(command, dependencies);

    detection.recordOccurrence(
      { ...command, matchType: "exact", providerScore: 0.98 },
      dependencies.clock,
    );

    expect(detection.snapshot()).toMatchObject({
      domain: "example.com",
      matchType: "exact",
      occurrenceCount: 2,
      providerScore: 0.98,
      sourceUrl: "https://example.com/gallery/item?a=1&b=2",
    });
  });

  it("rejects URLs outside HTTP and HTTPS", () => {
    expect(() => normalizeDetectionUrl("file:///tmp/image.png")).toThrow(
      DomainValidationError,
    );
  });
});
