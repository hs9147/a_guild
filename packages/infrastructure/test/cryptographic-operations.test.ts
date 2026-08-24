import { describe, expect, it } from "vitest";

import { InMemoryCryptographicOperations } from "../src/index.js";

describe("cryptographic operations telemetry", () => {
  it("aggregates bounded KMS latency and raises a critical consecutive-failure alert", () => {
    let now = new Date("2026-08-24T00:00:00.000Z");
    const operations = new InMemoryCryptographicOperations({
      configured: { kms: true },
      criticalConsecutiveFailures: 3,
      now: () => now,
    });
    for (const [index, durationMs] of [10, 20, 30].entries()) {
      now = new Date(now.getTime() + 1_000);
      operations.record({
        at: now.toISOString(),
        durationMs,
        failureCode:
          index === 0
            ? "secret arn and token must never escape"
            : "ThrottlingException",
        operation: "kms_sign",
        outcome: "failed",
        service: "kms",
      });
    }

    expect(operations.status()).toMatchObject({
      alerts: {
        reasons: ["kms_consecutive_failures"],
        status: "critical",
      },
      services: {
        kms: {
          consecutiveFailures: 3,
          counts: { attempted: 3, failed: 3, succeeded: 0 },
          lastFailure: { code: "throttlingexception" },
          latency: { averageMs: 20, maximumMs: 30, totalMs: 60 },
        },
        tsa: { configured: false },
      },
    });
    expect(JSON.stringify(operations.status())).not.toContain("secret");
  });

  it("resets consecutive failures after recovery and clears aged warnings", () => {
    let now = new Date("2026-08-24T00:00:00.000Z");
    const operations = new InMemoryCryptographicOperations({
      configured: { tsa: true },
      failureWindowMs: 60_000,
      now: () => now,
    });
    operations.record({
      at: now.toISOString(),
      durationMs: 4,
      failureCode: "http_503",
      operation: "tsa_submit",
      outcome: "failed",
      service: "tsa",
    });
    now = new Date(now.getTime() + 1_000);
    operations.record({
      at: now.toISOString(),
      durationMs: 6,
      operation: "tsa_verify",
      outcome: "succeeded",
      service: "tsa",
    });

    expect(operations.status()).toMatchObject({
      alerts: { reasons: ["tsa_recent_failures"], status: "warning" },
      services: { tsa: { consecutiveFailures: 0 } },
    });
    now = new Date(now.getTime() + 61_000);
    expect(operations.status().alerts).toMatchObject({
      reasons: [],
      status: "ok",
    });
  });

  it("rejects mismatched service and operation observations", () => {
    const operations = new InMemoryCryptographicOperations();
    expect(() =>
      operations.record({
        at: new Date().toISOString(),
        durationMs: 1,
        operation: "tsa_verify",
        outcome: "succeeded",
        service: "kms",
      }),
    ).toThrow(/operation/u);
  });
});
