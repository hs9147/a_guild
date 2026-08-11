import type { OutboxEvent } from "../events/outbox-event.js";
import type { License } from "../model/license.js";
import type {
  LicenseAcceptanceSession,
  LicenseAcceptanceSessionSnapshot,
} from "../model/license-acceptance-session.js";

export interface LicenseAcceptanceSessionRepository {
  accept(
    session: LicenseAcceptanceSession,
    license: License,
    events: readonly OutboxEvent[],
  ): Promise<LicenseAcceptanceSessionSnapshot>;
  create(
    session: LicenseAcceptanceSession,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
  findAllByLicense(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseAcceptanceSessionSnapshot[]>;
  findById(
    workspaceId: string,
    sessionId: string,
  ): Promise<LicenseAcceptanceSessionSnapshot | null>;
  save(
    session: LicenseAcceptanceSession,
    events?: readonly OutboxEvent[],
  ): Promise<LicenseAcceptanceSessionSnapshot>;
}
