import { describe, expect, it } from "vitest";

import {
  cryptographicAlertLabel,
  cryptographicServiceLabel,
} from "../app/cryptographic-operations-view";

describe("cryptographic operations view helpers", () => {
  it("renders stable labels without exposing provider details", () => {
    expect(cryptographicAlertLabel("kms_consecutive_failures"))
      .toContain("KMS 연속 실패");
    expect(cryptographicAlertLabel("tsa_recent_failures"))
      .toContain("최근 TSA");
    expect(cryptographicServiceLabel(service(false, 0))).toBe("비활성");
    expect(cryptographicServiceLabel(service(true, 2))).toBe(
      "연속 실패 2회",
    );
  });
});

function service(configured: boolean, consecutiveFailures: number) {
  return {
    configured,
    consecutiveFailures,
    counts: { attempted: 0, failed: 0, succeeded: 0 },
    latency: { averageMs: 0, maximumMs: 0, totalMs: 0 },
    lastFailure: null,
    lastSuccessAt: null,
  };
}
