import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  License,
  LicenseSnapshot,
} from "../model/license.js";

export interface LicenseRenewalResolution {
  acceptedAt: string;
  licenseId: string;
  resolvedByLicenseId: string;
}

export interface LicenseRepository {
  findRenewalResolutions(
    workspaceId: string,
    licenseIds: readonly string[],
  ): Promise<LicenseRenewalResolution[]>;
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
