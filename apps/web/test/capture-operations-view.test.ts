import { describe, expect, it } from "vitest";

import {
  captureAlertLabel,
  captureCleanupLabel,
} from "../app/capture-operations-view";

describe("capture operations view helpers", () => {
  it("renders stable Korean labels for cleanup and processing alerts", () => {
    expect(captureAlertLabel("case_capture_cleanup_failed"))
      .toContain("정리 실패");
    expect(captureAlertLabel("case_capture_processing_critical"))
      .toContain("위험");
    expect(captureCleanupLabel(null)).toBe("실행 기록 없음");
    expect(captureCleanupLabel({
      completedAt: "2026-08-24T00:00:00.000Z",
      startedAt: "2026-08-23T23:59:00.000Z",
      status: "failed",
    })).toContain("실패");
  });
});
