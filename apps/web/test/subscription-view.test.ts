import { describe, expect, it } from "vitest";

import {
  formatBytes,
  monitoringIntervalsForMinimum,
  usagePercent,
} from "../app/subscription-view";

describe("subscription view helpers", () => {
  it("filters monitoring choices by the active plan minimum", () => {
    expect(
      monitoringIntervalsForMinimum(1_440).map((option) => option.value),
    ).toEqual([1_440, 10_080, 43_200]);
    expect(monitoringIntervalsForMinimum(60)[0]?.value).toBe(60);
  });

  it("bounds usage percentages and formats binary storage", () => {
    expect(usagePercent(3, 3)).toBe(100);
    expect(usagePercent(4, 3)).toBe(100);
    expect(usagePercent(1, undefined)).toBeNull();
    expect(formatBytes(1024 ** 3)).toBe("1 GiB");
  });
});
