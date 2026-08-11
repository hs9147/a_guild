import type {
  CaseCaptureRepository,
  CaseEvidenceAttachmentRepository,
  CaseResponseRepository,
  CaseResponseDeliveryRepository,
  CaseRepository,
  DetectionRepository,
  EvidencePackageRepository,
  LicenseAcceptanceSessionRepository,
  LicenseDocumentRepository,
  LicenseRepository,
  LicenseSignatureEnvelopeRepository,
  LicenseTemplateRepository,
  MonitoringAllowlistRepository,
  MonitoringProviderBillingRepository,
  MonitoringProviderBillingImportRepository,
  MonitoringProviderBillingSourceRepository,
  MonitoringProviderBillingFetchRepository,
  MonitoringProviderCallRepository,
  MonitoringRunQueryRepository,
  MonitoringRunRepository,
  NotificationRepository,
  WorkRepository,
  WorkspaceRepository,
  WorkspaceDeletionRepository,
  VaultFileRepository,
} from "@artist-guild/domain";
import type { Pool } from "pg";

import { PostgresCaseRepository } from "./postgres-case-repository.js";
import { PostgresCaseCaptureRepository } from "./postgres-case-capture-repository.js";
import { PostgresCaseEvidenceAttachmentRepository } from "./postgres-case-evidence-attachment-repository.js";
import { PostgresCaseResponseRepository } from "./postgres-case-response-repository.js";
import { PostgresCaseResponseDeliveryRepository } from "./postgres-case-response-delivery-repository.js";
import { PostgresDetectionRepository } from "./postgres-detection-repository.js";
import { PostgresEvidencePackageRepository } from "./postgres-evidence-package-repository.js";
import { PostgresLicenseAcceptanceSessionRepository } from "./postgres-license-acceptance-session-repository.js";
import { PostgresLicenseRepository } from "./postgres-license-repository.js";
import { PostgresLicenseSignatureEnvelopeRepository } from "./postgres-license-signature-envelope-repository.js";
import { PostgresLicenseTemplateRepository } from "./postgres-license-template-repository.js";
import { PostgresLicenseDocumentRepository } from "./postgres-license-document-repository.js";
import { PostgresMonitoringAllowlistRepository } from "./postgres-monitoring-allowlist-repository.js";
import { PostgresMonitoringProviderBillingRepository } from "./postgres-monitoring-provider-billing-repository.js";
import { PostgresMonitoringProviderBillingImportRepository } from "./postgres-monitoring-provider-billing-import-repository.js";
import { PostgresMonitoringProviderBillingSourceRepository } from "./postgres-monitoring-provider-billing-source-repository.js";
import { PostgresMonitoringProviderBillingFetchRepository } from "./postgres-monitoring-provider-billing-fetch-repository.js";
import { PostgresMonitoringProviderCallRepository } from "./postgres-monitoring-provider-call-repository.js";
import { PostgresMonitoringRunRepository } from "./postgres-monitoring-run-repository.js";
import { PostgresNotificationRepository } from "./postgres-notification-repository.js";
import { PostgresWorkRepository } from "./postgres-work-repository.js";
import { PostgresWorkspaceRepository } from "./postgres-workspace-repository.js";
import { PostgresWorkspaceDeletionRepository } from "./postgres-workspace-deletion-repository.js";
import { PostgresVaultFileRepository } from "./postgres-vault-file-repository.js";

export interface RepositorySet {
  caseCaptures: CaseCaptureRepository;
  caseEvidenceAttachments: CaseEvidenceAttachmentRepository;
  caseResponses: CaseResponseRepository;
  caseResponseDeliveries: CaseResponseDeliveryRepository;
  cases: CaseRepository;
  detections: DetectionRepository;
  evidencePackages: EvidencePackageRepository;
  licenseAcceptanceSessions: LicenseAcceptanceSessionRepository;
  licenseDocuments: LicenseDocumentRepository;
  licenses: LicenseRepository;
  licenseSignatureEnvelopes: LicenseSignatureEnvelopeRepository;
  licenseTemplates: LicenseTemplateRepository;
  monitoringAllowlist: MonitoringAllowlistRepository;
  monitoringProviderBilling: MonitoringProviderBillingRepository;
  monitoringProviderBillingImports: MonitoringProviderBillingImportRepository;
  monitoringProviderBillingSources: MonitoringProviderBillingSourceRepository;
  monitoringProviderBillingFetch: MonitoringProviderBillingFetchRepository;
  monitoringProviderCalls: MonitoringProviderCallRepository;
  monitoringRuns: MonitoringRunRepository & MonitoringRunQueryRepository;
  notifications: NotificationRepository;
  works: WorkRepository;
  workspaces: WorkspaceRepository;
  workspaceDeletions: WorkspaceDeletionRepository;
  vaultFiles: VaultFileRepository;
}

export function createPostgresRepositories(pool: Pool): RepositorySet {
  return {
    caseCaptures: new PostgresCaseCaptureRepository(pool),
    caseEvidenceAttachments:
      new PostgresCaseEvidenceAttachmentRepository(pool),
    caseResponses: new PostgresCaseResponseRepository(pool),
    caseResponseDeliveries: new PostgresCaseResponseDeliveryRepository(pool),
    cases: new PostgresCaseRepository(pool),
    detections: new PostgresDetectionRepository(pool),
    evidencePackages: new PostgresEvidencePackageRepository(pool),
    licenseAcceptanceSessions:
      new PostgresLicenseAcceptanceSessionRepository(pool),
    licenseDocuments: new PostgresLicenseDocumentRepository(pool),
    licenses: new PostgresLicenseRepository(pool),
    licenseSignatureEnvelopes:
      new PostgresLicenseSignatureEnvelopeRepository(pool),
    licenseTemplates: new PostgresLicenseTemplateRepository(pool),
    monitoringAllowlist:
      new PostgresMonitoringAllowlistRepository(pool),
    monitoringProviderBilling:
      new PostgresMonitoringProviderBillingRepository(pool),
    monitoringProviderBillingImports:
      new PostgresMonitoringProviderBillingImportRepository(pool),
    monitoringProviderBillingSources:
      new PostgresMonitoringProviderBillingSourceRepository(pool),
    monitoringProviderBillingFetch:
      new PostgresMonitoringProviderBillingFetchRepository(pool),
    monitoringProviderCalls:
      new PostgresMonitoringProviderCallRepository(pool),
    monitoringRuns: new PostgresMonitoringRunRepository(pool),
    notifications: new PostgresNotificationRepository(pool),
    works: new PostgresWorkRepository(pool),
    workspaces: new PostgresWorkspaceRepository(pool),
    workspaceDeletions: new PostgresWorkspaceDeletionRepository(pool),
    vaultFiles: new PostgresVaultFileRepository(pool),
  };
}
