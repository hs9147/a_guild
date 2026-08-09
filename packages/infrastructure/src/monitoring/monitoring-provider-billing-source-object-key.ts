import type {
  StoreMonitoringProviderBillingSourceInput,
} from "@artist-guild/domain";

export function monitoringProviderBillingSourceObjectKey(
  input: Pick<
    StoreMonitoringProviderBillingSourceInput,
    "provider" | "sha256" | "workspaceId"
  >,
): string {
  return [
    "monitoring-billing-sources",
    encodeURIComponent(input.workspaceId),
    encodeURIComponent(input.provider),
    `${input.sha256}.source`,
  ].join("/");
}
