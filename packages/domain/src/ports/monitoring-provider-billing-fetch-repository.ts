import type {
  MonitoringProviderBillingFetchConfigurationResponse,
  MonitoringProviderBillingFetchRunResponse,
} from "@artist-guild/contracts";

export interface ClaimMonitoringProviderBillingFetchRunInput {
  configuration: MonitoringProviderBillingFetchConfigurationResponse;
  id: string;
  periodEndedAt: string;
  periodStartedAt: string;
  reclaimBefore: string;
  retryBefore: string;
  startedAt: string;
}

export type ClaimMonitoringProviderBillingFetchRunResult =
  | {
      acquired: true;
      run: MonitoringProviderBillingFetchRunResponse;
    }
  | {
      acquired: false;
      reason: "configuration_changed" | "configuration_disabled";
    }
  | {
      acquired: false;
      reason: "already_finished" | "in_progress" | "retry_delayed";
      run: MonitoringProviderBillingFetchRunResponse;
    };

export interface CompleteMonitoringProviderBillingFetchRunInput {
  attemptCount: number;
  billingImportId: string;
  finishedAt: string;
  runId: string;
  workspaceId: string;
}

export interface FailMonitoringProviderBillingFetchRunInput {
  attemptCount: number;
  errorCode: string;
  failedAt: string;
  runId: string;
  workspaceId: string;
}

export interface MonitoringProviderBillingFetchConfigurationCursor {
  configurationId: string;
  workspaceId: string;
}

export interface MonitoringProviderBillingFetchRepository {
  claimRun(
    input: ClaimMonitoringProviderBillingFetchRunInput,
  ): Promise<ClaimMonitoringProviderBillingFetchRunResult>;
  completeRun(
    input: CompleteMonitoringProviderBillingFetchRunInput,
  ): Promise<MonitoringProviderBillingFetchRunResponse>;
  createConfiguration(
    record: MonitoringProviderBillingFetchConfigurationResponse,
  ): Promise<void>;
  failRun(
    input: FailMonitoringProviderBillingFetchRunInput,
  ): Promise<MonitoringProviderBillingFetchRunResponse>;
  findAllConfigurations(
    workspaceId: string,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse[]>;
  findConfigurationById(
    workspaceId: string,
    configurationId: string,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse | null>;
  findEnabledConfigurations(
    limit: number,
    after?: MonitoringProviderBillingFetchConfigurationCursor,
  ): Promise<MonitoringProviderBillingFetchConfigurationResponse[]>;
  findRuns(
    workspaceId: string,
    limit: number,
    configurationId?: string,
  ): Promise<MonitoringProviderBillingFetchRunResponse[]>;
  updateConfiguration(
    record: MonitoringProviderBillingFetchConfigurationResponse,
  ): Promise<void>;
}

export interface ExecuteMonitoringProviderBillingFetchTargetInput {
  configuration: MonitoringProviderBillingFetchConfigurationResponse;
  periodEndedAt: string;
  periodStartedAt: string;
}

export interface MonitoringProviderBillingFetchTargetExecutor {
  execute(
    input: ExecuteMonitoringProviderBillingFetchTargetInput,
  ): Promise<{ billingImportId: string }>;
}
