import {
  type FindMonitoringRunsInput,
  type MonitoringRunQueryRepository,
  type MonitoringRunRecord,
  type MonitoringRunSummaryMetrics,
  type SummarizeMonitoringRunsInput,
} from "@artist-guild/domain";

export class InMemoryMonitoringRunQueryRepository
  implements MonitoringRunQueryRepository
{
  private readonly runs: MonitoringRunRecord[];

  constructor(runs: MonitoringRunRecord[] = []) {
    this.runs = structuredClone(runs);
  }

  async findAll(
    input: FindMonitoringRunsInput,
  ): Promise<MonitoringRunRecord[]> {
    return this.filtered(input)
      .filter(
        (run) => !input.status || run.status === input.status,
      )
      .sort(
        (left, right) =>
          right.startedAt.localeCompare(left.startedAt) ||
          right.id.localeCompare(left.id),
      )
      .slice(0, input.limit)
      .map((run) => structuredClone(run));
  }

  async summarize(
    input: SummarizeMonitoringRunsInput,
  ): Promise<MonitoringRunSummaryMetrics> {
    const runs = this.filtered(input);
    const durations = runs.flatMap((run) =>
      run.finishedAt
        ? [
            new Date(run.finishedAt).getTime() -
              new Date(run.startedAt).getTime(),
          ]
        : [],
    );

    return {
      averageDurationMs:
        durations.length > 0
          ? Math.round(
              durations.reduce(
                (total, duration) => total + duration,
                0,
              ) / durations.length,
            )
          : null,
      matchesReceived: runs.reduce(
        (total, run) => total + (run.matchesReceived ?? 0),
        0,
      ),
      providerCalls: {
        averageDurationMs: null,
        billing: {
          confirmedCosts: [],
          statusCounts: {
            billed: 0,
            notBilled: 0,
            unreconciled: 0,
          },
        },
        costEstimates: [],
        requestedUnits: 0,
        statusCounts: {
          failed: 0,
          started: 0,
          succeeded: 0,
        },
        total: 0,
        unpricedRequestedUnits: 0,
      },
      recorded: runs.reduce(
        (total, run) => total + (run.recorded ?? 0),
        0,
      ),
      statusCounts: {
        completed: runs.filter((run) => run.status === "completed")
          .length,
        failed: runs.filter((run) => run.status === "failed").length,
        running: runs.filter((run) => run.status === "running").length,
        skipped: runs.filter((run) => run.status === "skipped").length,
      },
      total: runs.length,
    };
  }

  private filtered(
    input: SummarizeMonitoringRunsInput,
  ): MonitoringRunRecord[] {
    return this.runs.filter(
      (run) =>
        run.workspaceId === input.workspaceId &&
        run.startedAt >= input.from &&
        run.startedAt <= input.to &&
        (!input.workId || run.workId === input.workId) &&
        (!input.provider || run.provider === input.provider),
    );
  }
}
