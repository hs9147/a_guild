import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  License,
  LicenseSnapshot,
} from "../model/license.js";

export interface LicenseRepository {
  findRenewalChain(
    workspaceId: string,
    renewalRootLicenseId: string,
  ): Promise<LicenseSnapshot[]>;
  findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<LicenseSnapshot[]>;
  findById(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseSnapshot | null>;
  save(
    license: License,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
