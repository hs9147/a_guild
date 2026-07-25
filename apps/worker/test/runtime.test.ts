import type { JobEnvelope } from "@artist-guild/contracts";
import { describe, expect, it, vi } from "vitest";

import { UnsupportedJobError, WorkerRuntime } from "../src/runtime.js";

const job: JobEnvelope<{ workId: string }> = {
  id: "job-1",
  occurredAt: "2026-07-26T00:00:00.000Z",
  payload: { workId: "work-1" },
  traceId: "trace-1",
  type: "monitor.work.requested",
  version: 1,
  workspaceId: "workspace-1",
};

describe("WorkerRuntime", () => {
  it("routes a job to its registered handler", async () => {
    const runtime = new WorkerRuntime();
    const handler = vi.fn(async () => undefined);
    runtime.register(job.type, handler);

    await runtime.process(job);

    expect(handler).toHaveBeenCalledWith(job);
  });

  it("rejects unsupported jobs", async () => {
    const runtime = new WorkerRuntime();

    await expect(runtime.process(job)).rejects.toBeInstanceOf(
      UnsupportedJobError,
    );
  });
});
