import type { LicenseSignatureWebhookStatus } from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  LicenseSignatureEnvelope,
  LicenseSignatureEnvelopeSnapshot,
} from "../model/license-signature-envelope.js";
import type { License } from "../model/license.js";

export interface LicenseSignatureEnvelopeEventRecord {
  applied: boolean;
  envelopeId: string;
  id: string;
  occurredAt: string;
  payloadSha256: string;
  provider: string;
  providerEventId: string;
  receivedAt: string;
  status: LicenseSignatureWebhookStatus;
  workspaceId: string;
}

export interface CreateLicenseSignatureEnvelopeResult {
  created: boolean;
  record: LicenseSignatureEnvelopeSnapshot;
}

export interface ApplyLicenseSignatureEnvelopeEventInput {
  envelope: LicenseSignatureEnvelope;
  event: LicenseSignatureEnvelopeEventRecord;
  events: readonly OutboxEvent[];
  expectedUpdatedAt: string;
  license?: License;
}

export type ApplyLicenseSignatureEnvelopeEventResult =
  | {
      outcome: "applied" | "duplicate";
      record: LicenseSignatureEnvelopeSnapshot;
    }
  | {
      outcome: "concurrent";
      record: LicenseSignatureEnvelopeSnapshot;
    };

export interface LicenseSignatureEnvelopeRepository {
  applyEvent(
    input: ApplyLicenseSignatureEnvelopeEventInput,
  ): Promise<ApplyLicenseSignatureEnvelopeEventResult>;
  create(
    envelope: LicenseSignatureEnvelope,
    events?: readonly OutboxEvent[],
  ): Promise<CreateLicenseSignatureEnvelopeResult>;
  findAllByLicense(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseSignatureEnvelopeSnapshot[]>;
  findById(
    workspaceId: string,
    envelopeId: string,
  ): Promise<LicenseSignatureEnvelopeSnapshot | null>;
  findByLicenseRevision(
    workspaceId: string,
    licenseId: string,
    revisionNumber: number,
  ): Promise<LicenseSignatureEnvelopeSnapshot | null>;
}
