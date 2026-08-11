import {
  CaseCaptureService,
  CaseEvidenceAttachmentService,
  CaseResponseService,
  CaseResponseDeliveryService,
  type CaseResponseDeliveryProvider,
  type CaseEvidenceAttachmentServiceOptions,
  CaseService,
  EvidencePackageService,
  type EvidenceManifestIntegrityService,
  type EvidencePdfRenderer,
  LicenseDocumentService,
  LicenseAcceptanceService,
  type LicenseAcceptanceSecurity,
  LicenseSignatureEnvelopeService,
  type LicenseSignatureProvider,
  type LicenseSignatureWebhookVerifier,
  LicenseDetectionReclassificationService,
  type LicensePdfRenderer,
  LicenseService,
  LicenseTemplateService,
  NotificationService,
  MonitoringAuthorizationService,
  MonitoringAllowlistReclassificationService,
  MonitoringAllowlistService,
  MonitoringProviderBillingService,
  MonitoringProviderBillingImportService,
  MonitoringProviderBillingFetchConfigurationService,
  MonitoringRunQueryService,
  MonitoringService,
  WorkService,
  WorkspaceService,
  VaultService,
  type MonitoringRunQueryRepository,
  type MonitoringProviderBillingImportRepository,
  type MonitoringProviderBillingRepository,
  type MonitoringProviderCallRepository,
  type NotificationRepository,
  type VaultObjectStore,
  type VaultServiceOptions,
  WorkspaceDeletionService,
  type WorkspaceDeletionServiceOptions,
  type ObjectDeletionStore,
  type WorkspaceDeletionObjectStoreKind,
} from "@artist-guild/domain";
import {
  type RepositorySet,
  InMemoryCaseCaptureRepository,
  InMemoryCaseEvidenceAttachmentRepository,
  InMemoryCaseResponseRepository,
  InMemoryCaseResponseDeliveryRepository,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryEvidencePackageRepository,
  InMemoryLicenseRepository,
  InMemoryLicenseAcceptanceSessionRepository,
  InMemoryLicenseTemplateRepository,
  InMemoryLicenseDocumentRepository,
  InMemoryLicenseSignatureEnvelopeRepository,
  InMemoryMonitoringAllowlistRepository,
  InMemoryMonitoringProviderBillingRepository,
  InMemoryMonitoringProviderBillingImportRepository,
  InMemoryMonitoringProviderBillingSourceRepository,
  InMemoryMonitoringProviderBillingFetchRepository,
  InMemoryMonitoringProviderCallRepository,
  InMemoryMonitoringRunQueryRepository,
  InMemoryNotificationRepository,
  InMemoryWorkRepository,
  InMemoryWorkspaceRepository,
  InMemoryWorkspaceDeletionRepository,
  InMemoryVaultFileRepository,
  InMemoryVaultObjectStore,
  HmacEvidenceManifestIntegrity,
  PdfLibEvidenceRenderer,
  PdfLibLicenseRenderer,
  NodeLicenseAcceptanceSecurity,
  RandomIdGenerator,
  SystemClock,
  DisabledCaseResponseDeliveryProvider,
  DisabledLicenseSignatureProvider,
  DisabledLicenseSignatureWebhookVerifier,
} from "@artist-guild/infrastructure";

import type { RequestAuthenticator } from "./auth/oidc-authenticator.js";
import { WorkspaceAccess } from "./auth/workspace-access.js";

export interface AppContext {
  caseCaptureService: CaseCaptureService;
  caseEvidenceAttachmentService: CaseEvidenceAttachmentService;
  caseResponseService: CaseResponseService;
  caseResponseDeliveryService: CaseResponseDeliveryService;
  caseService: CaseService;
  evidencePackageService: EvidencePackageService;
  licenseDocumentService: LicenseDocumentService;
  licenseAcceptanceService: LicenseAcceptanceService;
  licenseSignatureEnvelopeService: LicenseSignatureEnvelopeService;
  licenseSignatureWebhookVerifier: LicenseSignatureWebhookVerifier;
  licenseDetectionReclassificationService: LicenseDetectionReclassificationService;
  licenseService: LicenseService;
  licenseTemplateService: LicenseTemplateService;
  notificationService: NotificationService;
  monitoringAllowlistReclassificationService: MonitoringAllowlistReclassificationService;
  monitoringAllowlistService: MonitoringAllowlistService;
  monitoringProviderBillingService: MonitoringProviderBillingService;
  monitoringProviderBillingImportService: MonitoringProviderBillingImportService;
  monitoringProviderBillingFetchConfigurationService: MonitoringProviderBillingFetchConfigurationService;
  monitoringRunQueryService: MonitoringRunQueryService;
  monitoringService: MonitoringService;
  workspaceAccess: WorkspaceAccess;
  workspaceDeletionService: WorkspaceDeletionService;
  workspaceService: WorkspaceService;
  workService: WorkService;
  vaultService: VaultService;
}

export interface AppContextOptions {
  authenticator?: RequestAuthenticator;
  caseEvidenceObjectStore?: VaultObjectStore;
  caseEvidenceOptions?: CaseEvidenceAttachmentServiceOptions;
  caseResponseDeliveryProvider?: CaseResponseDeliveryProvider;
  evidenceIntegrity?: EvidenceManifestIntegrityService;
  evidencePdfRenderer?: EvidencePdfRenderer;
  licensePdfRenderer?: LicensePdfRenderer;
  licenseAcceptanceSecurity?: LicenseAcceptanceSecurity;
  licenseSignatureProvider?: LicenseSignatureProvider;
  licenseSignatureWebhookVerifier?: LicenseSignatureWebhookVerifier;
  monitoringRunQueryRepository?: MonitoringRunQueryRepository;
  monitoringProviderBillingImportRepository?:
    MonitoringProviderBillingImportRepository;
  monitoringProviderBillingRepository?: MonitoringProviderBillingRepository;
  monitoringProviderCallRepository?: MonitoringProviderCallRepository;
  notificationRepository?: NotificationRepository;
  repositories?: RepositorySet;
  vaultObjectStore?: VaultObjectStore;
  vaultOptions?: VaultServiceOptions;
  workspaceDeletionObjectStores?: Partial<
    Record<WorkspaceDeletionObjectStoreKind, ObjectDeletionStore>
  >;
  workspaceDeletionOptions?: WorkspaceDeletionServiceOptions;
}

export function createAppContext(
  options: AppContextOptions = {},
): AppContext {
  const inMemoryWorkspaces = new InMemoryWorkspaceRepository();
  const inMemoryLicenses = new InMemoryLicenseRepository();
  const repositories = options.repositories ?? {
    caseCaptures: new InMemoryCaseCaptureRepository(),
    caseEvidenceAttachments:
      new InMemoryCaseEvidenceAttachmentRepository(),
    caseResponses: new InMemoryCaseResponseRepository(),
    caseResponseDeliveries:
      new InMemoryCaseResponseDeliveryRepository(),
    cases: new InMemoryCaseRepository(),
    detections: new InMemoryDetectionRepository(),
    evidencePackages: new InMemoryEvidencePackageRepository(),
    licenseAcceptanceSessions:
      new InMemoryLicenseAcceptanceSessionRepository(inMemoryLicenses),
    licenseDocuments: new InMemoryLicenseDocumentRepository(),
    licenses: inMemoryLicenses,
    licenseSignatureEnvelopes:
      new InMemoryLicenseSignatureEnvelopeRepository(inMemoryLicenses),
    licenseTemplates: new InMemoryLicenseTemplateRepository(),
    monitoringAllowlist:
      new InMemoryMonitoringAllowlistRepository(),
    monitoringProviderBilling:
      options.monitoringProviderBillingRepository ??
      new InMemoryMonitoringProviderBillingRepository(),
    monitoringProviderBillingImports:
      options.monitoringProviderBillingImportRepository ??
      new InMemoryMonitoringProviderBillingImportRepository(),
    monitoringProviderBillingSources:
      new InMemoryMonitoringProviderBillingSourceRepository(),
    monitoringProviderBillingFetch:
      new InMemoryMonitoringProviderBillingFetchRepository(),
    monitoringProviderCalls:
      options.monitoringProviderCallRepository ??
      new InMemoryMonitoringProviderCallRepository(),
    monitoringRuns: new InMemoryMonitoringRunQueryRepository(),
    notifications: new InMemoryNotificationRepository(),
    works: new InMemoryWorkRepository(),
    workspaces: inMemoryWorkspaces,
    workspaceDeletions: new InMemoryWorkspaceDeletionRepository(
      inMemoryWorkspaces,
    ),
    vaultFiles: new InMemoryVaultFileRepository(),
  };
  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };

  const workspaceService = new WorkspaceService(
    repositories.workspaces,
    dependencies,
  );
  const vaultObjectStore =
    options.vaultObjectStore ?? new InMemoryVaultObjectStore();
  const caseEvidenceObjectStore =
    options.caseEvidenceObjectStore ??
    new InMemoryVaultObjectStore({
      uploadUrlPrefix: "/v1/case-evidence/uploads",
    });
  const memoryMode = options.repositories === undefined;
  const defaultCaseEvidenceDeletionStore = asDeletionStore(
    caseEvidenceObjectStore,
  );
  const defaultVaultDeletionStore = asDeletionStore(vaultObjectStore);
  const deletionStores: Partial<
    Record<WorkspaceDeletionObjectStoreKind, ObjectDeletionStore>
  > = {
    ...(defaultCaseEvidenceDeletionStore &&
    (options.caseEvidenceObjectStore || memoryMode)
      ? { case_evidence: defaultCaseEvidenceDeletionStore }
      : {}),
    ...(defaultVaultDeletionStore &&
    (options.vaultObjectStore || memoryMode)
      ? {
          vault_public: defaultVaultDeletionStore,
          vault_source: defaultVaultDeletionStore,
        }
      : {}),
    ...options.workspaceDeletionObjectStores,
  };
  const monitoringAllowlistService =
    new MonitoringAllowlistService(
      repositories.monitoringAllowlist,
      repositories.works,
      dependencies,
    );
  const licenseService = new LicenseService(
    repositories.licenses,
    repositories.works,
    dependencies,
    repositories.licenseTemplates,
  );
  const monitoringAuthorizationService =
    new MonitoringAuthorizationService(
      monitoringAllowlistService,
      licenseService,
    );
  const evidenceIntegrity =
    options.evidenceIntegrity ??
    new HmacEvidenceManifestIntegrity(
      "development-only-evidence-signing-secret-change-me",
      { keyId: "development-evidence-hmac-v1" },
    );
  const licenseDocumentService = new LicenseDocumentService(
    repositories.licenses,
    repositories.works,
    repositories.licenseDocuments,
    options.licensePdfRenderer ?? new PdfLibLicenseRenderer(),
    dependencies,
  );
  const licenseSignatureProvider =
    options.licenseSignatureProvider ??
    new DisabledLicenseSignatureProvider();

  return {
    caseCaptureService: new CaseCaptureService(
      repositories.cases,
      repositories.caseCaptures,
      dependencies,
    ),
    caseEvidenceAttachmentService:
      new CaseEvidenceAttachmentService(
        repositories.cases,
        repositories.caseEvidenceAttachments,
        caseEvidenceObjectStore,
        dependencies,
        options.caseEvidenceOptions,
      ),
    caseResponseService: new CaseResponseService(
      repositories.cases,
      repositories.caseResponses,
      dependencies,
    ),
    caseResponseDeliveryService: new CaseResponseDeliveryService(
      repositories.cases,
      repositories.caseResponses,
      repositories.caseResponseDeliveries,
      options.caseResponseDeliveryProvider ??
        new DisabledCaseResponseDeliveryProvider(),
      dependencies,
    ),
    caseService: new CaseService(
      repositories.works,
      repositories.detections,
      repositories.cases,
      dependencies,
    ),
    evidencePackageService: new EvidencePackageService(
      repositories.cases,
      repositories.caseCaptures,
      repositories.caseEvidenceAttachments,
      repositories.caseResponses,
      repositories.caseResponseDeliveries,
      repositories.detections,
      repositories.works,
      repositories.vaultFiles,
      repositories.licenses,
      repositories.evidencePackages,
      evidenceIntegrity,
      options.evidencePdfRenderer ?? new PdfLibEvidenceRenderer(),
      dependencies,
    ),
    licenseDocumentService,
    licenseAcceptanceService: new LicenseAcceptanceService(
      repositories.licenseAcceptanceSessions,
      repositories.licenses,
      repositories.works,
      options.licenseAcceptanceSecurity ??
        new NodeLicenseAcceptanceSecurity(),
      dependencies,
    ),
    licenseSignatureEnvelopeService: new LicenseSignatureEnvelopeService(
      repositories.licenseSignatureEnvelopes,
      repositories.licenses,
      licenseDocumentService,
      licenseSignatureProvider,
      dependencies,
    ),
    licenseSignatureWebhookVerifier:
      options.licenseSignatureWebhookVerifier ??
      new DisabledLicenseSignatureWebhookVerifier(),
    licenseDetectionReclassificationService:
      new LicenseDetectionReclassificationService(
        repositories.licenses,
        repositories.detections,
        dependencies,
      ),
    licenseService,
    licenseTemplateService: new LicenseTemplateService(
      repositories.licenseTemplates,
      dependencies,
    ),
    monitoringAllowlistReclassificationService:
      new MonitoringAllowlistReclassificationService(
        repositories.monitoringAllowlist,
        repositories.detections,
        dependencies,
      ),
    monitoringAllowlistService,
    monitoringProviderBillingService:
      new MonitoringProviderBillingService(
        repositories.monitoringProviderCalls,
        repositories.monitoringProviderBilling,
        dependencies,
      ),
    monitoringProviderBillingImportService:
      new MonitoringProviderBillingImportService(
        repositories.monitoringProviderCalls,
        repositories.monitoringProviderBilling,
        repositories.monitoringProviderBillingImports,
        dependencies,
      ),
    monitoringProviderBillingFetchConfigurationService:
      new MonitoringProviderBillingFetchConfigurationService(
        repositories.monitoringProviderBillingFetch,
        dependencies,
      ),
    monitoringRunQueryService: new MonitoringRunQueryService(
      options.monitoringRunQueryRepository ??
        repositories.monitoringRuns,
      dependencies.clock,
    ),
    monitoringService: new MonitoringService(
      repositories.works,
      repositories.detections,
      dependencies,
      monitoringAuthorizationService,
    ),
    notificationService: new NotificationService(
      options.notificationRepository ?? repositories.notifications,
      dependencies,
      repositories.licenses,
    ),
    workspaceAccess: new WorkspaceAccess(
      workspaceService,
      options.authenticator,
    ),
    workspaceDeletionService: new WorkspaceDeletionService(
      repositories.workspaces,
      repositories.workspaceDeletions,
      deletionStores,
      dependencies,
      options.workspaceDeletionOptions,
    ),
    workspaceService,
    workService: new WorkService(repositories.works, dependencies),
    vaultService: new VaultService(
      repositories.works,
      repositories.vaultFiles,
      vaultObjectStore,
      dependencies,
      options.vaultOptions,
    ),
  };
}

function asDeletionStore(
  store: VaultObjectStore,
): ObjectDeletionStore | undefined {
  return store.deleteObject
    ? { deleteObject: (objectKey) => store.deleteObject!(objectKey) }
    : undefined;
}
