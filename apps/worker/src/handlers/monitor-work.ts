import type {
  JobEnvelope,
  MonitorWorkPayload,
} from "@artist-guild/contracts";
import type {
  MonitoringExecutionService,
} from "@artist-guild/domain";

export interface MonitorWorkHandlerOptions {
  log?: (entry: Record<string, unknown>) => void;
}

export function createMonitorWorkHandler(
  service: Pick<MonitoringExecutionService, "execute">,
  options: MonitorWorkHandlerOptions = {},
): (
  job: JobEnvelope<MonitorWorkPayload>,
) => Promise<void> {
  const log =
    options.log ??
    ((entry) => {
      process.stdout.write(`${JSON.stringify(entry)}\n`);
    });

  return async (
    job: JobEnvelope<MonitorWorkPayload>,
  ): Promise<void> => {
    const result = await service.execute({
      idempotencyKey: job.payload.idempotencyKey ?? job.id,
      trigger: job.payload.trigger ?? "manual",
      workId: job.payload.workId,
      workspaceId: job.workspaceId,
    });

    log({
      event: "monitor_work_completed",
      executionStatus: result.executionStatus,
      jobId: job.id,
      runId: result.run.id,
      runStatus: result.run.status,
      traceId: job.traceId,
      workId: job.payload.workId,
      workspaceId: job.workspaceId,
      ...(result.executionStatus === "executed"
        ? result.monitoring
        : {}),
    });
  };
}
