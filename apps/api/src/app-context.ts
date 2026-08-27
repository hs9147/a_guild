import {
  AuditExportService,
  type AuditExportRepository,
  type CaseCaptureProcessor,
  type CaseCaptureRepository,
  CaseCaptureOperationsService,
  type CaseCaptureOperationsServiceOptions,
  type CaseCaptureServiceOptions,
  CaseCaptureService,
  CaseEvidenceAttachmentService,
  CaseResponseService,
  CaseResponseDeliveryService,
  type CaseResponseDeliveryProvider,
  type CaseResponseDeliveryWebhookVerifier,
  type CaseResponseInboundEmailParser,
  type CaseEvidenceAttachmentServiceOptions,
  CaseService,
  CryptographicOperationsService,
  type CryptographicOperationsQuery,
  EvidencePackageService,
  EventOperationsService,
  type EventOperationsServiceOptions,
  type EventOperationsRepository,
  type EvidenceManifestIntegrityService,
  type EvidenceTimestampAuthority,
  type EvidenceArchiveRenderer,
  type EvidencePdfRenderer,
  LicenseDocumentService,
  LicenseAcceptanceService,
  type LicenseAcceptanceSecurity,
  LicenseSignatureEnvelopeService,
  type LicenseSignatureProvider,
  type LicenseSignatureArtifactStore,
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
  SubscriptionService,
  SubjectActivityDisclosureService,
  type SubjectActivityDisclosureServiceOptions,
  type SubscriptionProviderWebhookVerifier,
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
  WorkspaceDataExportService,
  WorkspaceEmailInvitationService,
  type WorkspaceEmailInvitationProvider,
  WorkspaceSupportAccessService,
  WorkspaceRetentionPolicyService,
  VaultProcessingRequestService,
  type JobQueue,
  type WorkspaceDeletionServiceOptions,
  type WorkspaceDataExportRepository,
  type ObjectDeletionStore,
  type WorkspaceDeletionObjectStoreKind,
} from "@artist-guild/domain";
import {
  type RepositorySet,
  InMemoryCaseCaptureRepository,
  InMemoryAuditExportRepository,
  InMemoryCaseEvidenceAttachmentRepository,
  InMemoryCaseResponseRepository,
  InMemoryCaseResponseDeliveryRepository,
  InMemoryCaseRepository,
  InMemoryDetectionRepository,
  InMemoryEvidencePackageRepository,
  InMemoryEventOperationsRepository,
  InMemoryLicenseRepository,
  InMemoryLicenseAcceptanceSessionRepository,
  InMemoryLicenseTemplateRepository,
  InMemoryLicenseDocumentRepository,
  InMemoryLicenseSignatureEnvelopeRepository,
  InMemoryLicenseSignatureArtifactStore,
  InMemoryMonitoringAllowlistRepository,
  InMemoryMonitoringProviderBillingRepository,
  InMemoryMonitoringProviderBillingImportRepository,
  InMemoryMonitoringProviderBillingSourceRepository,
  InMemoryMonitoringProviderBillingFetchRepository,
  InMemoryMonitoringProviderCallRepository,
  InMemoryMonitoringRunQueryRepository,
  InMemoryNotificationRepository,
  InMemorySubscriptionRepository,
  InMemorySubjectActivityDisclosureRepository,
  InMemoryWorkRepository,
  InMemoryWorkspaceRepository,
  InMemoryWorkspaceDeletionRepository,
  InMemoryWorkspaceDataExportRepository,
  InMemoryWorkspaceEmailInvitationRepository,
  InMemoryWorkspaceSupportAccessRepository,
  InMemoryWorkspaceRetentionPolicyRepository,
  InMemoryJobQueue,
  InMemoryCryptographicOperations,
  InMemoryVaultFileRepository,
  InMemoryVaultObjectStore,
  HmacEvidenceManifestIntegrity,
  PdfLibEvidenceRenderer,
  PdfLibLicenseRenderer,
  NodeLicenseAcceptanceSecurity,
  RandomIdGenerator,
  SystemClock,
  DisabledCaseResponseDeliveryProvider,
  DisabledCaseResponseDeliveryWebhookVerifier,
  DisabledLicenseSignatureProvider,
  DisabledLicenseSignatureWebhookVerifier,
  DisabledSubscriptionWebhookVerifier,
  StreamingZipEvidenceArchiveRenderer,
  BoundedRfc822InboundEmailParser,
} from "@artist-guild/infrastructure";

import type { RequestAuthenticator } from "./auth/oidc-authenticator.js";
import { A2aAccess } from "./auth/a2a-access.js";
import { buildAgentCard } from "./modules/a2a/card.js";
import { WorkspaceAccess } from "./auth/workspace-access.js";
import { CursorPagination } from "./pagination.js";
import type { CursorSigningKey } from "./pagination.js";

export interface AppContext {
  auditExportService: AuditExportService;
  caseCaptureService: CaseCaptureService;
  caseEvidenceAttachmentService: CaseEvidenceAttachmentService;
  caseResponseService: CaseResponseService;
  caseResponseDeliveryService: CaseResponseDeliveryService;
  caseResponseDeliveryWebhookVerifier: CaseResponseDeliveryWebhookVerifier;
  caseService: CaseService;
  cursorPagination: CursorPagination;
  cryptographicOperationsService: CryptographicOperationsService;
  evidencePackageService: EvidencePackageService;
  eventOperationsService: EventOperationsService;
  caseCaptureOperationsService: CaseCaptureOperationsService;
  licenseDocumentService: LicenseDocumentService;
  licenseAcceptanceService: LicenseAcceptanceService;
  licenseSignatureEnvelopeService: LicenseSignatureEnvelopeService;
  licenseSignatureWebhookVerifier: LicenseSignatureWebhookVerifier;
  licenseDetectionReclassificationService: LicenseDetectionReclassificationService;
  licenseService: LicenseService;
  licenseTemplateService: LicenseTemplateService;
  notificationService: NotificationService;
  subscriptionService: SubscriptionService;
  subscriptionWebhookVerifier: SubscriptionProviderWebhookVerifier;
  subjectActivityDisclosureService: SubjectActivityDisclosureService;
  monitoringAllowlistReclassificationService: MonitoringAllowlistReclassificationService;
  monitoringAllowlistService: MonitoringAllowlistService;
  monitoringProviderBillingService: MonitoringProviderBillingService;
  monitoringProviderBillingImportService: MonitoringProviderBillingImportService;
  monitoringProviderBillingFetchConfigurationService: MonitoringProviderBillingFetchConfigurationService;
  monitoringRunQueryService: MonitoringRunQueryService;
  monitoringService: MonitoringService;
  /**
   * A2A 표면의 문. **설정되지 않으면 `undefined`이고 그때 `/a2a`가 아예 서지
   * 않는다** — 반쯤 열린 문을 만들지 않는다.
   */
  a2aAccess?: A2aAccess;
  agentCard?: Record<string, unknown>;
  workspaceAccess: WorkspaceAccess;
  workspaceDeletionService: WorkspaceDeletionService;
  workspaceDataExportService: WorkspaceDataExportService;
  workspaceEmailInvitationService: WorkspaceEmailInvitationService;
  workspaceSupportAccessService: WorkspaceSupportAccessService;
  workspaceRetentionPolicyService: WorkspaceRetentionPolicyService;
  workspaceService: WorkspaceService;
  workService: WorkService;
  vaultService: VaultService;
  vaultProcessingRequestService: VaultProcessingRequestService;
}

export interface AppContextOptions {
  auditExportRepository?: AuditExportRepository;
  a2aAuthenticator?: RequestAuthenticator;
  agentCardConfig?: { ansName: string; url: string; version: string };
  authenticator?: RequestAuthenticator;
  caseEvidenceObjectStore?: VaultObjectStore;
  caseEvidenceOptions?: CaseEvidenceAttachmentServiceOptions;
  caseCaptureDownloadObjectStore?: VaultObjectStore;
  caseCaptureDownloadTtlMs?: number;
  caseCaptureProcessor?: CaseCaptureProcessor;
  caseCaptureRepository?: CaseCaptureRepository;
  caseCaptureServiceOptions?: CaseCaptureServiceOptions;
  caseCaptureOperationsOptions?: CaseCaptureOperationsServiceOptions;
  caseResponseDeliveryProvider?: CaseResponseDeliveryProvider;
  caseResponseDeliveryWebhookVerifier?: CaseResponseDeliveryWebhookVerifier;
  caseResponseInboundEmailParser?: CaseResponseInboundEmailParser;
  cursorSigningSecret?: string;
  cursorSigningKeys?: CursorSigningKey[];
  cursorMaximumClockSkewMs?: number;
  cursorTtlMs?: number;
  cryptographicOperations?: CryptographicOperationsQuery;
  evidenceIntegrity?: EvidenceManifestIntegrityService;
  evidenceTimestampAuthority?: EvidenceTimestampAuthority;
  evidenceArchiveRenderer?: EvidenceArchiveRenderer;
  jobQueue?: JobQueue;
  evidencePdfRenderer?: EvidencePdfRenderer;
  eventOperationsRepository?: EventOperationsRepository;
  eventOperationsOptions?: EventOperationsServiceOptions;
  licensePdfRenderer?: LicensePdfRenderer;
  licenseAcceptanceSecurity?: LicenseAcceptanceSecurity;
  licenseSignatureProvider?: LicenseSignatureProvider;
  licenseSignatureArtifactStore?: LicenseSignatureArtifactStore;
  licenseSignatureWebhookVerifier?: LicenseSignatureWebhookVerifier;
  monitoringRunQueryRepository?: MonitoringRunQueryRepository;
  monitoringProviderBillingImportRepository?:
    MonitoringProviderBillingImportRepository;
  monitoringProviderBillingRepository?: MonitoringProviderBillingRepository;
  monitoringProviderCallRepository?: MonitoringProviderCallRepository;
  notificationRepository?: NotificationRepository;
  repositories?: RepositorySet;
  subscriptionWebhookVerifier?: SubscriptionProviderWebhookVerifier;
  subjectActivityDisclosureOptions?: SubjectActivityDisclosureServiceOptions;
  vaultObjectStore?: VaultObjectStore;
  vaultPublicObjectStore?: VaultObjectStore;
  vaultOptions?: VaultServiceOptions;
  workspaceDeletionObjectStores?: Partial<
    Record<WorkspaceDeletionObjectStoreKind, ObjectDeletionStore>
  >;
  workspaceDeletionOptions?: WorkspaceDeletionServiceOptions;
  workspaceDataExportRepository?: WorkspaceDataExportRepository;
  workspaceEmailInvitationAcceptanceBaseUrl?: string;
  workspaceEmailInvitationProvider?: WorkspaceEmailInvitationProvider;
}

export function createAppContext(
  options: AppContextOptions = {},
): AppContext {
  const inMemoryWorkspaces = new InMemoryWorkspaceRepository();
  const inMemoryLicenses = new InMemoryLicenseRepository();
  const inMemoryWorks = new InMemoryWorkRepository();
  const inMemoryVaultFiles = new InMemoryVaultFileRepository();
  const inMemoryMonitoringRuns = new InMemoryMonitoringRunQueryRepository();
  const inMemoryLicenseAcceptances =
    new InMemoryLicenseAcceptanceSessionRepository(inMemoryLicenses);
  const inMemoryLicenseSignatures =
    new InMemoryLicenseSignatureEnvelopeRepository(inMemoryLicenses);
  const repositories = options.repositories ?? {
    auditExports:
      options.auditExportRepository ?? new InMemoryAuditExportRepository(),
    caseCaptures:
      options.caseCaptureRepository ?? new InMemoryCaseCaptureRepository(),
    caseEvidenceAttachments:
      new InMemoryCaseEvidenceAttachmentRepository(),
    caseResponses: new InMemoryCaseResponseRepository(),
    caseResponseDeliveries:
      new InMemoryCaseResponseDeliveryRepository(),
    cases: new InMemoryCaseRepository(),
    detections: new InMemoryDetectionRepository(),
    evidencePackages: new InMemoryEvidencePackageRepository(),
    eventOperations:
      options.eventOperationsRepository ??
      new InMemoryEventOperationsRepository(),
    licenseAcceptanceSessions: inMemoryLicenseAcceptances,
    licenseDocuments: new InMemoryLicenseDocumentRepository(),
    licenses: inMemoryLicenses,
    licenseSignatureEnvelopes: inMemoryLicenseSignatures,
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
    monitoringRuns: inMemoryMonitoringRuns,
    notifications: new InMemoryNotificationRepository(),
    works: inMemoryWorks,
    workspaces: inMemoryWorkspaces,
    workspaceDeletions: new InMemoryWorkspaceDeletionRepository(
      inMemoryWorkspaces,
    ),
    workspaceDataExports:
      options.workspaceDataExportRepository ??
      new InMemoryWorkspaceDataExportRepository(),
    workspaceEmailInvitations: new InMemoryWorkspaceEmailInvitationRepository(
      inMemoryWorkspaces,
    ),
    workspaceSupportAccess: new InMemoryWorkspaceSupportAccessRepository(),
    workspaceRetentionPolicies: new InMemoryWorkspaceRetentionPolicyRepository(),
    vaultFiles: inMemoryVaultFiles,
    subscriptions: new InMemorySubscriptionRepository(
      inMemoryWorks,
      inMemoryVaultFiles,
      inMemoryMonitoringRuns,
    ),
    subjectActivityDisclosures:
      new InMemorySubjectActivityDisclosureRepository(
        inMemoryWorks,
        inMemoryLicenses,
        inMemoryLicenseAcceptances,
        inMemoryLicenseSignatures,
      ),
  };
  const dependencies = {
    clock: new SystemClock(),
    ids: new RandomIdGenerator(),
  };

  const workspaceService = new WorkspaceService(
    repositories.workspaces,
    dependencies,
  );
  const subscriptionService = new SubscriptionService(
    repositories.subscriptions,
    dependencies,
  );
  const subjectActivityDisclosureService =
    new SubjectActivityDisclosureService(
      repositories.subjectActivityDisclosures,
      workspaceService,
      dependencies,
      options.subjectActivityDisclosureOptions,
    );

  const auditExportService = new AuditExportService(
    repositories.auditExports,
    workspaceService,
    dependencies,
  );
  const workspaceDataExportService = new WorkspaceDataExportService(
    repositories.workspaceDataExports,
    workspaceService,
    dependencies,
  );
  const workspaceEmailInvitationService = new WorkspaceEmailInvitationService(
    repositories.workspaceEmailInvitations,
    repositories.workspaces,
    workspaceService,
    dependencies,
    {
      ...(options.workspaceEmailInvitationAcceptanceBaseUrl
        ? {
            acceptanceBaseUrl:
              options.workspaceEmailInvitationAcceptanceBaseUrl,
          }
        : {}),
      ...(options.workspaceEmailInvitationProvider
        ? { provider: options.workspaceEmailInvitationProvider }
        : {}),
    },
  );
  const workspaceSupportAccessService = new WorkspaceSupportAccessService(
    repositories.workspaceSupportAccess,
    repositories.workspaces,
    workspaceService,
    dependencies,
  );
  const workspaceRetentionPolicyService = new WorkspaceRetentionPolicyService(
    repositories.workspaceRetentionPolicies,
    workspaceService,
    dependencies,
  );
  const eventOperationsService = new EventOperationsService(
    repositories.eventOperations,
    workspaceService,
    dependencies,
    options.eventOperationsOptions,
  );
  const cryptographicOperationsService = new CryptographicOperationsService(
    options.cryptographicOperations ??
      new InMemoryCryptographicOperations(),
    workspaceService,
  );
  const caseCaptureOperationsService = new CaseCaptureOperationsService(
    repositories.caseCaptures,
    undefined,
    workspaceService,
    dependencies,
    options.caseCaptureOperationsOptions,
  );
  const vaultObjectStore =
    options.vaultObjectStore ?? new InMemoryVaultObjectStore();
  const caseEvidenceObjectStore =
    options.caseEvidenceObjectStore ??
    new InMemoryVaultObjectStore({
      uploadUrlPrefix: "/v1/case-evidence/uploads",
    });
  const memoryMode = options.repositories === undefined;
  const jobQueue = options.jobQueue ?? (memoryMode ? new InMemoryJobQueue() : undefined);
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
  const caseEvidenceAttachmentService =
    new CaseEvidenceAttachmentService(
      repositories.cases,
      repositories.caseEvidenceAttachments,
      caseEvidenceObjectStore,
      dependencies,
      options.caseEvidenceOptions,
    );

  return {
    auditExportService,
    caseCaptureOperationsService,
    cryptographicOperationsService,
    eventOperationsService,
    workspaceDataExportService,
    workspaceEmailInvitationService,
    workspaceSupportAccessService,
    workspaceRetentionPolicyService,
    caseCaptureService: new CaseCaptureService(
      repositories.cases,
      repositories.caseCaptures,
      dependencies,
      options.caseCaptureProcessor,
      options.caseCaptureDownloadObjectStore
        ? {
            objects: options.caseCaptureDownloadObjectStore,
            ...(options.caseCaptureDownloadTtlMs !== undefined
              ? { downloadTtlMs: options.caseCaptureDownloadTtlMs }
              : {}),
          }
        : undefined,
      options.caseCaptureServiceOptions,
    ),
    caseEvidenceAttachmentService,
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
      {
        attachments: caseEvidenceAttachmentService,
        emailParser:
          options.caseResponseInboundEmailParser ??
          new BoundedRfc822InboundEmailParser({
            maxDecodedAttachmentBytes:
              caseEvidenceAttachmentService.maxFileSizeBytes,
          }),
        originalMessageObjects: caseEvidenceObjectStore,
      },
    ),
    caseResponseDeliveryWebhookVerifier:
      options.caseResponseDeliveryWebhookVerifier ??
      new DisabledCaseResponseDeliveryWebhookVerifier(),
    cursorPagination: new CursorPagination(
      options.cursorSigningKeys ?? options.cursorSigningSecret ??
        "development-only-cursor-signing-secret-change-me",
      {
        ...(options.cursorMaximumClockSkewMs !== undefined
          ? { maximumClockSkewMs: options.cursorMaximumClockSkewMs }
          : {}),
        ...(options.cursorTtlMs !== undefined ? { ttlMs: options.cursorTtlMs } : {}),
      },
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
      {
        archiveRenderer:
          options.evidenceArchiveRenderer ??
          new StreamingZipEvidenceArchiveRenderer(),
        ...(options.caseCaptureDownloadObjectStore
          ? { caseCaptureObjects: options.caseCaptureDownloadObjectStore }
          : {}),
        caseEvidenceObjects: caseEvidenceObjectStore,
        vaultObjects: vaultObjectStore,
      },
      options.evidenceTimestampAuthority,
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
      options.licenseSignatureArtifactStore ??
        new InMemoryLicenseSignatureArtifactStore(),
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
    subscriptionService,
    subjectActivityDisclosureService,
    subscriptionWebhookVerifier:
      options.subscriptionWebhookVerifier ??
      new DisabledSubscriptionWebhookVerifier(),
    ...(options.a2aAuthenticator
      ? { a2aAccess: new A2aAccess(workspaceService, options.a2aAuthenticator) }
      : {}),
    ...(options.agentCardConfig
      ? { agentCard: buildAgentCard(options.agentCardConfig) }
      : {}),
    workspaceAccess: new WorkspaceAccess(
      workspaceService,
      options.authenticator,
      workspaceSupportAccessService,
    ),
    workspaceDeletionService: new WorkspaceDeletionService(
      repositories.workspaces,
      repositories.workspaceDeletions,
      deletionStores,
      dependencies,
      options.workspaceDeletionOptions,
    ),
    workspaceService,
    workService: new WorkService(
      repositories.works,
      dependencies,
      subscriptionService,
    ),
    vaultService: new VaultService(
      repositories.works,
      repositories.vaultFiles,
      vaultObjectStore,
      dependencies,
      {
        ...options.vaultOptions,
        ...(options.vaultPublicObjectStore
          ? { publicDerivativeStore: options.vaultPublicObjectStore }
          : {}),
      },
    ),
    vaultProcessingRequestService: new VaultProcessingRequestService(
      repositories.vaultFiles,
      jobQueue,
      dependencies,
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
