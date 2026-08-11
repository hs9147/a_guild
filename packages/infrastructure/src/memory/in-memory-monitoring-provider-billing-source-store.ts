import type {
  MonitoringProviderBillingSourceStore,
  StoreMonitoringProviderBillingSourceInput,
} from "@artist-guild/domain";

import { monitoringProviderBillingSourceObjectKey } from "../monitoring/monitoring-provider-billing-source-object-key.js";

export interface InMemoryMonitoringProviderBillingSourceObject {
  bytes: Uint8Array;
  contentType: string;
  sourceReference: string;
}

export class InMemoryMonitoringProviderBillingSourceStore
  implements MonitoringProviderBillingSourceStore
{
  private readonly objects = new Map<
    string,
    InMemoryMonitoringProviderBillingSourceObject
  >();

  async store(
    input: StoreMonitoringProviderBillingSourceInput,
  ): Promise<string> {
    const key = monitoringProviderBillingSourceObjectKey(input);
    this.objects.set(key, {
      bytes: Uint8Array.from(input.bytes),
      contentType: input.contentType,
      sourceReference: input.sourceReference,
    });
    return key;
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  read(
    objectKey: string,
  ): InMemoryMonitoringProviderBillingSourceObject | undefined {
    const value = this.objects.get(objectKey);
    return value
      ? { ...value, bytes: Uint8Array.from(value.bytes) }
      : undefined;
  }
}
