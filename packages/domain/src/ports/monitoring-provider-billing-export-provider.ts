import type {
  ImportMonitoringProviderBillingExportRowRequest,
} from "@artist-guild/contracts";

export interface FetchMonitoringProviderBillingExportInput {
  periodEndedAt: string;
  periodStartedAt: string;
  workspaceId: string;
}

export interface MonitoringProviderBillingExport {
  periodEndedAt: string;
  periodStartedAt: string;
  rows: ImportMonitoringProviderBillingExportRowRequest[];
  sourceBytes: Uint8Array;
  sourceContentType: string;
  sourceReference: string;
}

export interface MonitoringProviderBillingExportProvider {
  readonly providerId: string;
  fetch(
    input: FetchMonitoringProviderBillingExportInput,
  ): Promise<MonitoringProviderBillingExport>;
}

export interface StoreMonitoringProviderBillingSourceInput {
  bytes: Uint8Array;
  contentType: string;
  provider: string;
  sha256: string;
  sourceReference: string;
  workspaceId: string;
}

export interface MonitoringProviderBillingSourceStore {
  store(
    input: StoreMonitoringProviderBillingSourceInput,
  ): Promise<string>;
}

export class MonitoringProviderBillingFetchError extends Error {
  override readonly name = "MonitoringProviderBillingFetchError";

  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
