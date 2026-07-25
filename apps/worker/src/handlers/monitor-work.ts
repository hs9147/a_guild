import type {
  JobEnvelope,
  MonitorWorkPayload,
} from "@artist-guild/contracts";

export async function handleMonitorWork(
  job: JobEnvelope<MonitorWorkPayload>,
): Promise<void> {
  process.stdout.write(
    `${JSON.stringify({
      event: "monitor_work_received",
      jobId: job.id,
      traceId: job.traceId,
      workId: job.payload.workId,
      workspaceId: job.workspaceId,
    })}\n`,
  );
}
