import {
  MonitoringProviderBillingFetchError,
  MonitoringProviderBillingFetchService,
  type MonitoringProviderBillingFetchTargetExecutor,
  type MonitoringProviderBillingImportService,
  type MonitoringProviderBillingSourceRepository,
  type MonitoringProviderBillingSourceStore,
  type WorkDependencies,
  type WorkspaceRepository,
} from "@artist-guild/domain";

import { HttpJsonMonitoringProviderBillingExportProvider } from "./http-json-monitoring-provider-billing-export-provider.js";

export interface MonitoringProviderBillingSecretResolver {
  resolve(reference: string): Promise<string>;
}

export class EnvironmentMonitoringProviderBillingSecretResolver
  implements MonitoringProviderBillingSecretResolver
{
  constructor(
    private readonly environment: NodeJS.ProcessEnv = process.env,
  ) {}

  async resolve(reference: string): Promise<string> {
    const match = /^env:([A-Z][A-Z0-9_]{0,127})$/u.exec(reference);
    if (!match?.[1]) {
      throw new MonitoringProviderBillingFetchError(
        "secret_reference_unsupported",
        "지원하지 않는 청구 adapter secret 참조입니다.",
      );
    }
    const value = this.environment[match[1]]?.trim();
    if (!value) {
      throw new MonitoringProviderBillingFetchError(
        "secret_unavailable",
        "청구 adapter secret을 확인할 수 없습니다.",
      );
    }
    return value;
  }
}

export interface ConfiguredMonitoringProviderBillingFetchTargetExecutorOptions {
  allowedEndpointHosts?: readonly string[];
  fetchImplementation?: typeof fetch;
  maximumResponseBytes?: number;
  maximumSourceBytes?: number;
  requireAuthToken?: boolean;
  requireEndpointAllowlist?: boolean;
  requireHttps?: boolean;
  systemSubject?: string;
  timeoutMs?: number;
}

export class ConfiguredMonitoringProviderBillingFetchTargetExecutor
  implements MonitoringProviderBillingFetchTargetExecutor
{
  private readonly allowedEndpointHosts: ReadonlySet<string>;

  constructor(
    private readonly imports: Pick<
      MonitoringProviderBillingImportService,
      "importExport"
    >,
    private readonly sourceStore: MonitoringProviderBillingSourceStore,
    private readonly sources: MonitoringProviderBillingSourceRepository,
    private readonly workspaces: Pick<WorkspaceRepository, "findById">,
    private readonly dependencies: Pick<WorkDependencies, "clock">,
    private readonly secrets: MonitoringProviderBillingSecretResolver,
    private readonly options: ConfiguredMonitoringProviderBillingFetchTargetExecutorOptions = {},
  ) {
    this.allowedEndpointHosts = new Set(
      (options.allowedEndpointHosts ?? [])
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    );
    if (
      options.requireEndpointAllowlist &&
      this.allowedEndpointHosts.size === 0
    ) {
      throw new Error(
        "운영 다중 청구 fetch에는 endpoint host 허용 목록이 필요합니다.",
      );
    }
  }

  async execute(input: Parameters<MonitoringProviderBillingFetchTargetExecutor["execute"]>[0]) {
    let endpoint: URL;
    try {
      endpoint = new URL(input.configuration.endpointUrl);
    } catch {
      throw new MonitoringProviderBillingFetchError(
        "provider_endpoint_invalid",
        "청구 adapter endpoint가 올바르지 않습니다.",
      );
    }
    if (
      !["http:", "https:"].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    ) {
      throw new MonitoringProviderBillingFetchError(
        "provider_endpoint_invalid",
        "청구 adapter endpoint가 올바르지 않습니다.",
      );
    }
    if (this.options.requireHttps && endpoint.protocol !== "https:") {
      throw new MonitoringProviderBillingFetchError(
        "provider_endpoint_insecure",
        "운영 청구 adapter endpoint는 HTTPS여야 합니다.",
      );
    }
    if (
      this.allowedEndpointHosts.size > 0 &&
      !this.allowedEndpointHosts.has(endpoint.hostname.toLowerCase())
    ) {
      throw new MonitoringProviderBillingFetchError(
        "provider_endpoint_not_allowed",
        "허용되지 않은 청구 adapter endpoint입니다.",
      );
    }
    let authToken: string | undefined;
    if (input.configuration.authSecretReference) {
      authToken = await this.secrets.resolve(
        input.configuration.authSecretReference,
      );
    }
    if (this.options.requireAuthToken && !authToken) {
      throw new MonitoringProviderBillingFetchError(
        "provider_auth_required",
        "운영 청구 adapter 인증 secret 참조가 필요합니다.",
      );
    }
    const provider = new HttpJsonMonitoringProviderBillingExportProvider(
      input.configuration.provider,
      endpoint.toString(),
      {
        ...(authToken ? { authToken } : {}),
        ...(this.options.fetchImplementation
          ? { fetchImplementation: this.options.fetchImplementation }
          : {}),
        ...(this.options.maximumResponseBytes !== undefined
          ? { maximumResponseBytes: this.options.maximumResponseBytes }
          : {}),
        ...(this.options.maximumSourceBytes !== undefined
          ? { maximumSourceBytes: this.options.maximumSourceBytes }
          : {}),
        ...(this.options.timeoutMs !== undefined
          ? { timeoutMs: this.options.timeoutMs }
          : {}),
      },
    );
    const fetcher = new MonitoringProviderBillingFetchService(
      this.imports,
      provider,
      this.sourceStore,
      this.sources,
      this.workspaces,
      this.dependencies,
      {
        ...(this.options.maximumSourceBytes !== undefined
          ? { maximumSourceBytes: this.options.maximumSourceBytes }
          : {}),
        ...(this.options.systemSubject
          ? { systemSubject: this.options.systemSubject }
          : {}),
      },
    );
    const result = await fetcher.fetch({
      periodEndedAt: input.periodEndedAt,
      periodStartedAt: input.periodStartedAt,
      workspaceId: input.configuration.workspaceId,
    });
    return { billingImportId: result.import.id };
  }
}
