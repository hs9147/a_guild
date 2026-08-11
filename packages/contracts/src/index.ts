export type ServiceStatus = "ok" | "degraded";

export interface HealthResponse {
  service: "artist-guild-api";
  status: ServiceStatus;
  timestamp: string;
  version: string;
}

export interface SystemCapability {
  id:
    | "identity"
    | "work-registry"
    | "vault"
    | "monitoring"
    | "case-management"
    | "licensing"
    | "documents"
    | "notifications"
    | "subscription"
    | "audit";
  status: "implemented" | "skeleton" | "planned";
}

export interface CapabilitiesResponse {
  architecture: "modular-monolith";
  capabilities: SystemCapability[];
}

export type WorkspaceRole =
  | "owner"
  | "admin"
  | "editor"
  | "viewer"
  | "support";

export type WorkspaceStatus =
  | "active"
  | "deleted"
  | "pending_deletion";

export interface CreateWorkspaceRequest {
  name: string;
}

export interface WorkspaceResponse {
  createdAt: string;
  createdBySubject: string;
  deletedAt?: string;
  deletionRequestId?: string;
  id: string;
  name: string;
  status: WorkspaceStatus;
  updatedAt: string;
}

export interface WorkspaceMembershipResponse {
  createdAt: string;
  role: WorkspaceRole;
  subject: string;
  updatedAt: string;
  workspaceId: string;
}

export interface WorkspaceMembershipView {
  membership: WorkspaceMembershipResponse;
  workspace: WorkspaceResponse;
}

export interface ListWorkspacesResponse {
  items: WorkspaceMembershipView[];
  nextCursor: null | string;
}

export interface ListWorkspaceMembershipsResponse {
  items: WorkspaceMembershipResponse[];
  nextCursor: null | string;
}

export interface UpsertWorkspaceMembershipRequest {
  role: WorkspaceRole;
}

export type WorkspaceDeletionStatus =
  | "cancelled"
  | "completed"
  | "executing"
  | "failed"
  | "scheduled";

export type WorkspaceDeletionRetentionReason =
  | "accepted_or_issued_license"
  | "evidence_package"
  | "license_document";

export interface WorkspaceDeletionRetentionException {
  objectCount: number;
  reason: WorkspaceDeletionRetentionReason;
  workCount: number;
}

export interface WorkspaceDeletionInventorySummary {
  deletableObjects: number;
  deletableWorks: number;
  retainedObjects: number;
  retainedWorks: number;
  totalObjects: number;
  totalWorks: number;
}

export interface WorkspaceDeletionRequestResponse {
  attempts: number;
  cancelledAt?: string;
  completedAt?: string;
  createdAt: string;
  id: string;
  inventory: WorkspaceDeletionInventorySummary;
  lastError?: string;
  policyVersion: string;
  retentionExceptions: WorkspaceDeletionRetentionException[];
  scheduledFor: string;
  startedAt?: string;
  status: WorkspaceDeletionStatus;
  updatedAt: string;
  workspaceId: string;
}

export interface CreateWorkspaceDeletionRequest {
  confirmation: string;
}

export interface ListWorkspaceDeletionRequestsResponse {
  items: WorkspaceDeletionRequestResponse[];
  nextCursor: null | string;
}

export type WorkStatus = "draft" | "active" | "archived";

export interface CreateWorkRequest {
  authoredAt?: string;
  /** @deprecated authoredAt을 사용한다. */
  createdAt?: string;
  description?: string;
  firstPublishedAt?: string;
  publicationUrls?: string[];
  title: string;
}

export interface UpdateWorkMetadataRequest {
  authoredAt?: null | string;
  description?: null | string;
  firstPublishedAt?: null | string;
  publicationUrls?: string[];
  title?: string;
}

export interface WorkMetadataRevisionResponse {
  authoredAt?: string;
  changedAt: string;
  changedBySubject: string;
  description?: string;
  firstPublishedAt?: string;
  publicationUrls: string[];
  revisionNumber: number;
  title: string;
}

export interface WorkResponse {
  authoredAt?: string;
  createdAt: string;
  createdBySubject: string;
  currentRevisionNumber: number;
  description?: string;
  firstPublishedAt?: string;
  id: string;
  publicationUrls: string[];
  revisions: WorkMetadataRevisionResponse[];
  status: WorkStatus;
  title: string;
  updatedAt: string;
  workspaceId: string;
}

export interface ListWorksResponse {
  items: WorkResponse[];
  nextCursor: null | string;
}

export interface UpdateWorkStatusRequest {
  status: WorkStatus;
}

export type VaultFileKind = "public" | "source";

export type VaultFileStatus =
  | "available"
  | "pending_upload"
  | "quarantined"
  | "verified"
  | "validated"
  | "rejected";

export type VaultFileFailureCode =
  | "upload_expired"
  | "size_mismatch"
  | "content_type_mismatch"
  | "checksum_mismatch"
  | "file_signature_unrecognized"
  | "file_signature_mismatch"
  | "malware_detected"
  | "file_structure_invalid"
  | "polyglot_suspected";

export interface CreateVaultUploadRequest {
  clientSha256: string;
  contentType: string;
  fileKind: Extract<VaultFileKind, "source">;
  fileName: string;
  sizeBytes: number;
}

export interface VaultFileResponse {
  actualSizeBytes?: number;
  clientSha256?: string;
  contentType: string;
  createdAt: string;
  derivativeContentType?: string;
  derivativeCreatedAt?: string;
  derivativeHeight?: number;
  derivativeProcessor?: string;
  derivativeSha256?: string;
  derivativeSizeBytes?: number;
  derivativeWidth?: number;
  detectedContentType?: string;
  expectedSizeBytes: number;
  expiresAt: string;
  failureCode?: VaultFileFailureCode;
  fileKind: VaultFileKind;
  fileName: string;
  formatValidationCompletedAt?: string;
  formatValidator?: string;
  id: string;
  malwareScanCompletedAt?: string;
  malwareScanner?: string;
  malwareThreatName?: string;
  receivedAt?: string;
  sha256?: string;
  sourceStoredAt?: string;
  status: VaultFileStatus;
  updatedAt: string;
  versionNumber: number;
  workId: string;
  workspaceId: string;
}

export interface VaultUploadTargetResponse {
  expiresAt: string;
  headers: Record<string, string>;
  method: "PUT";
  url: string;
}

export interface VaultDownloadTargetResponse {
  expiresAt: string;
  headers: Record<string, string>;
  method: "GET";
  url: string;
}

export interface CreateVaultUploadResponse {
  file: VaultFileResponse;
  target: VaultUploadTargetResponse;
}

export interface ListVaultFilesResponse {
  items: VaultFileResponse[];
  nextCursor: null | string;
}

export type DetectionMatchType = "exact" | "partial" | "similar";

export type DetectionReviewStatus =
  | "pending"
  | "authorized"
  | "needs_review"
  | "suspected_infringement"
  | "excluded";

export interface RecordDetectionRequest {
  detectedAt?: string;
  fingerprint?: string;
  imageUrl?: string;
  matchType: DetectionMatchType;
  provider: string;
  providerResultId?: string;
  providerScore?: number;
  sourceUrl: string;
  workId: string;
}

export interface DetectionResponse {
  createdAt: string;
  detectedAt: string;
  domain: string;
  fingerprint?: string;
  firstSeenAt: string;
  id: string;
  imageUrl?: string;
  lastSeenAt: string;
  matchType: DetectionMatchType;
  occurrenceCount: number;
  provider: string;
  providerResultId?: string;
  providerScore?: number;
  reviewNote?: string;
  reviewStatus: DetectionReviewStatus;
  reviewedAt?: string;
  sourceUrl: string;
  updatedAt: string;
  workId: string;
  workspaceId: string;
}

export interface ListDetectionsResponse {
  items: DetectionResponse[];
  nextCursor: null | string;
}

export interface ReviewDetectionRequest {
  note?: string;
  status: Exclude<DetectionReviewStatus, "pending">;
}

export type RightsCaseStatus =
  | "new"
  | "reviewing"
  | "contact_prepared"
  | "sent"
  | "waiting"
  | "resolved"
  | "closed_no_action";

export type CaseTimelineEventType = "created" | "status_changed";

export interface CaseTimelineEvent {
  at: string;
  fromStatus?: RightsCaseStatus;
  id: string;
  note?: string;
  toStatus: RightsCaseStatus;
  type: CaseTimelineEventType;
}

export interface CreateCaseRequest {
  detectionId: string;
  note?: string;
}

export interface UpdateCaseStatusRequest {
  note?: string;
  status: RightsCaseStatus;
}

export interface RightsCaseResponse {
  createdAt: string;
  detectionId: string;
  id: string;
  status: RightsCaseStatus;
  subjectUrl: string;
  timeline: CaseTimelineEvent[];
  title: string;
  updatedAt: string;
  workId: string;
  workspaceId: string;
}

export interface ListCasesResponse {
  items: RightsCaseResponse[];
  nextCursor: null | string;
}

export type CaseCaptureStatus = "captured" | "failed" | "requested";
export type CaseCaptureType = "browser_screenshot" | "http_snapshot";

export interface RequestCaseCaptureRequest {
  captureType?: CaseCaptureType;
  sourceUrl?: string;
}

export interface CaseCaptureResponse {
  browserRenderer?: string;
  captureType: CaseCaptureType;
  capturedAt?: string;
  caseId: string;
  completedAt?: string;
  contentType?: string;
  errorCode?: string;
  errorMessage?: string;
  finalUrl?: string;
  httpStatus?: number;
  id: string;
  requestedAt: string;
  requestedBySubject: string;
  screenshotHeight?: number;
  screenshotWidth?: number;
  sha256?: string;
  sizeBytes?: number;
  sourceUrl: string;
  status: CaseCaptureStatus;
  updatedAt: string;
  versionNumber: number;
  workspaceId: string;
}

export interface ListCaseCapturesResponse {
  items: CaseCaptureResponse[];
  nextCursor: null | string;
}

export type CaseEvidenceAttachmentStatus =
  | "available"
  | "pending_upload"
  | "quarantined"
  | "rejected"
  | "verified";

export type CaseEvidenceAttachmentFailureCode = VaultFileFailureCode;

export interface CreateCaseEvidenceAttachmentRequest {
  clientSha256: string;
  contentType: string;
  fileName: string;
  note?: string;
  sizeBytes: number;
}

export interface CaseEvidenceAttachmentResponse {
  actualSizeBytes?: number;
  caseId: string;
  clientSha256: string;
  contentType: string;
  createdAt: string;
  createdBySubject: string;
  detectedContentType?: string;
  evidenceStoredAt?: string;
  expectedSizeBytes: number;
  expiresAt: string;
  failureCode?: CaseEvidenceAttachmentFailureCode;
  fileName: string;
  formatValidationCompletedAt?: string;
  formatValidator?: string;
  id: string;
  malwareScanCompletedAt?: string;
  malwareScanner?: string;
  malwareThreatName?: string;
  note?: string;
  origin: "user_submitted";
  receivedAt?: string;
  sha256?: string;
  status: CaseEvidenceAttachmentStatus;
  updatedAt: string;
  versionNumber: number;
  workspaceId: string;
}

export interface CreateCaseEvidenceAttachmentResponse {
  attachment: CaseEvidenceAttachmentResponse;
  target: VaultUploadTargetResponse;
}

export interface CreateCaseEvidenceAttachmentDownloadResponse {
  attachment: CaseEvidenceAttachmentResponse;
  target: VaultDownloadTargetResponse;
}

export interface ListCaseEvidenceAttachmentsResponse {
  items: CaseEvidenceAttachmentResponse[];
  nextCursor: null | string;
}

export type CaseResponseType =
  | "attribution_request"
  | "license_offer"
  | "takedown_request";

export type CaseResponseChannel =
  | "email"
  | "other"
  | "platform_form";

export type CaseResponseStatus = "approved" | "draft";

export interface CaseResponseDraftContent {
  body: string;
  channel: CaseResponseChannel;
  recipientAddress: string;
  recipientName?: string;
  subject: string;
}

export interface CreateCaseResponseRequest
  extends CaseResponseDraftContent {
  responseType: CaseResponseType;
}

export type UpdateCaseResponseRequest = CaseResponseDraftContent;

export interface CaseResponseRevisionResponse
  extends CaseResponseDraftContent {
  createdAt: string;
  createdBySubject: string;
  revisionNumber: number;
}

export interface CaseResponseResponse {
  approvedAt?: string;
  approvedBySubject?: string;
  approvedRevisionNumber?: number;
  caseId: string;
  createdAt: string;
  createdBySubject: string;
  currentRevisionNumber: number;
  id: string;
  responseType: CaseResponseType;
  revisions: CaseResponseRevisionResponse[];
  status: CaseResponseStatus;
  updatedAt: string;
  workspaceId: string;
}

export interface ListCaseResponsesResponse {
  items: CaseResponseResponse[];
  nextCursor: null | string;
}

export type CaseResponseDeliveryStatus =
  | "bounced"
  | "delivered"
  | "failed"
  | "sending"
  | "submitted";

export interface CaseResponseDeliveryResponse {
  approvedAt: string;
  approvedBySubject: string;
  approvedRevision: CaseResponseRevisionResponse;
  approvedRevisionNumber: number;
  attempts: number;
  bouncedAt?: string;
  caseId: string;
  createdAt: string;
  deliveredAt?: string;
  failureCode?: string;
  failureMessage?: string;
  id: string;
  idempotencyKey: string;
  provider: string;
  providerMessageId?: string;
  responseId: string;
  responseType: CaseResponseType;
  status: CaseResponseDeliveryStatus;
  submittedAt?: string;
  updatedAt: string;
  workspaceId: string;
}

export interface ListCaseResponseDeliveriesResponse {
  items: CaseResponseDeliveryResponse[];
  nextCursor: null | string;
}

export interface RecordCaseResponseDeliveryStatusRequest {
  occurredAt?: string;
  providerEventId: string;
  reason?: string;
  status: "bounced" | "delivered" | "failed";
}

export interface CaseResponseInboundResponse {
  body: string;
  channel: CaseResponseChannel;
  createdAt: string;
  id: string;
  idempotencyKey: string;
  receivedAt: string;
  recordedBySubject: string;
  senderAddress: string;
  senderName?: string;
  subject?: string;
  deliveryId: string;
  workspaceId: string;
}

export interface CreateCaseResponseInboundRequest {
  body: string;
  channel: CaseResponseChannel;
  idempotencyKey: string;
  receivedAt?: string;
  senderAddress: string;
  senderName?: string;
  subject?: string;
}

export interface ListCaseResponseInboundResponses {
  items: CaseResponseInboundResponse[];
  nextCursor: null | string;
}

export interface ApprovedCaseResponseEvidence {
  approvedAt: string;
  approvedBySubject: string;
  approvedRevision: CaseResponseRevisionResponse;
  caseId: string;
  createdAt: string;
  createdBySubject: string;
  id: string;
  responseType: CaseResponseType;
  status: "approved";
  workspaceId: string;
}

export interface ApiErrorResponse {
  code: string;
  message: string;
  requestId: string;
}

export interface JobEnvelope<TPayload = unknown> {
  id: string;
  occurredAt: string;
  payload: TPayload;
  traceId: string;
  type: string;
  version: 1;
  workspaceId: string;
}

export interface MonitorWorkPayload {
  idempotencyKey?: string;
  trigger?:
    | "manual"
    | "scheduled"
    | "vault_file_available"
    | "work_activated";
  workId: string;
}

export interface CreateMonitoringAllowlistEntryRequest {
  domain: string;
  includeSubdomains?: boolean;
  note?: string;
  workId?: string;
}

export interface UpdateMonitoringAllowlistEntryRequest {
  domain?: string;
  includeSubdomains?: boolean;
  note?: null | string;
  workId?: null | string;
}

export interface MonitoringAllowlistEntryResponse {
  createdAt: string;
  domain: string;
  id: string;
  includeSubdomains: boolean;
  note?: string;
  updatedAt: string;
  workId?: string;
  workspaceId: string;
}

export interface ListMonitoringAllowlistEntriesResponse {
  items: MonitoringAllowlistEntryResponse[];
  nextCursor: null | string;
}

export interface ReclassifyMonitoringAllowlistEntryResponse {
  authorized: number;
  scanned: number;
}

export type MonitoringRunTrigger =
  | "manual"
  | "scheduled"
  | "vault_file_available"
  | "work_activated";

export type MonitoringRunStatus =
  | "completed"
  | "failed"
  | "running"
  | "skipped";

export type MonitoringRunSkipReason =
  | "derivative_unavailable"
  | "derivative_unsupported"
  | "work_not_active";

export interface MonitoringRunResponse {
  attemptCount: number;
  derivativeFileId?: string;
  errorCode?: string;
  finishedAt?: string;
  id: string;
  idempotencyKey: string;
  matchesReceived?: number;
  provider: string;
  recorded?: number;
  skipReason?: MonitoringRunSkipReason;
  startedAt: string;
  status: MonitoringRunStatus;
  trigger: MonitoringRunTrigger;
  updatedAt: string;
  workId: string;
  workspaceId: string;
}

export interface ListMonitoringRunsResponse {
  items: MonitoringRunResponse[];
  nextCursor: null | string;
}

export interface MonitoringRunSummaryResponse {
  averageDurationMs: number | null;
  matchesReceived: number;
  period: {
    from: string;
    to: string;
  };
  providerCalls: MonitoringProviderCallSummary;
  recorded: number;
  statusCounts: Record<MonitoringRunStatus, number>;
  total: number;
}

export type MonitoringProviderCallStatus =
  | "failed"
  | "started"
  | "succeeded";

export interface MonitoringProviderCallSummary {
  averageDurationMs: number | null;
  billing: MonitoringProviderBillingSummary;
  costEstimates: MonitoringProviderCostEstimate[];
  requestedUnits: number;
  statusCounts: Record<MonitoringProviderCallStatus, number>;
  total: number;
  unpricedRequestedUnits: number;
}

export interface MonitoringProviderCostEstimate {
  amountMicros: string;
  currency: string;
  pricingVersion: string;
  requestedUnits: number;
  status: MonitoringProviderCallStatus;
}

export type MonitoringProviderBillingStatus =
  | "billed"
  | "not_billed";

export type ReconcileMonitoringProviderCallRequest =
  | {
      amountMicros: string;
      billableUnits: number;
      currency: string;
      note?: string;
      providerReference?: string;
      status: "billed";
    }
  | {
      note?: string;
      providerReference?: string;
      status: "not_billed";
    };

export type CorrectMonitoringProviderCallBillingRequest =
  ReconcileMonitoringProviderCallRequest & {
    correctionReason: string;
  };

export interface MonitoringProviderBillingRecordResponse {
  amountMicros?: string;
  billableUnits: number;
  correctionReason?: string;
  createdAt: string;
  createdBySubject: string;
  currency?: string;
  id: string;
  idempotencyKey?: string;
  monitoringProviderCallId: string;
  note?: string;
  providerReference?: string;
  reconciledAt: string;
  revisionNumber: number;
  status: MonitoringProviderBillingStatus;
  supersedesBillingRecordId?: string;
  workspaceId: string;
}

export interface ListMonitoringProviderBillingRecordsResponse {
  items: MonitoringProviderBillingRecordResponse[];
}

export interface MonitoringProviderConfirmedCost {
  amountMicros: string;
  billableUnits: number;
  currency: string;
}

export interface MonitoringProviderBillingSummary {
  confirmedCosts: MonitoringProviderConfirmedCost[];
  statusCounts: {
    billed: number;
    notBilled: number;
    unreconciled: number;
  };
}

export type MonitoringProviderBillingImportMatchStatus =
  | "ambiguous"
  | "matched"
  | "unmatched";

export type MonitoringProviderBillingImportMatchReason =
  | "duplicate_export_request_id"
  | "exact_request_id"
  | "missing_request_id"
  | "multiple_matching_calls"
  | "no_matching_call";

export interface ImportMonitoringProviderBillingExportRowRequest {
  amountMicros: string;
  billableUnits: number;
  currency: string;
  providerReference: string;
  providerRequestId?: string;
  usageEndedAt?: string;
  usageStartedAt?: string;
}

export interface ImportMonitoringProviderBillingExportRequest {
  periodEndedAt: string;
  periodStartedAt: string;
  provider: string;
  rows: ImportMonitoringProviderBillingExportRowRequest[];
  sourceReference: string;
  sourceSha256: string;
}

export interface MonitoringProviderBillingImportResponse {
  ambiguousRowCount: number;
  id: string;
  importedAt: string;
  importedBySubject: string;
  matchedRowCount: number;
  normalizedSha256: string;
  periodEndedAt: string;
  periodStartedAt: string;
  provider: string;
  rowCount: number;
  sourceReference: string;
  sourceSha256: string;
  unmatchedRowCount: number;
  workspaceId: string;
}

export interface MonitoringProviderBillingImportRowResponse {
  amountMicros: string;
  billableUnits: number;
  candidateCallCount: number;
  currency: string;
  existingBillingRecordId?: string;
  id: string;
  importId: string;
  matchReason: MonitoringProviderBillingImportMatchReason;
  matchStatus: MonitoringProviderBillingImportMatchStatus;
  matchedCallId?: string;
  providerReference: string;
  providerRequestId?: string;
  recommendedReconciliation?: ReconcileMonitoringProviderCallRequest;
  rowNumber: number;
  usageEndedAt?: string;
  usageStartedAt?: string;
  workspaceId: string;
}

export interface ListMonitoringProviderBillingImportsResponse {
  items: MonitoringProviderBillingImportResponse[];
  nextCursor: null | string;
}

export interface ListMonitoringProviderBillingImportRowsResponse {
  items: MonitoringProviderBillingImportRowResponse[];
}

export interface ImportMonitoringProviderBillingExportResponse {
  created: boolean;
  import: MonitoringProviderBillingImportResponse;
  rows: MonitoringProviderBillingImportRowResponse[];
}

export interface CreateMonitoringProviderBillingFetchConfigurationRequest {
  authSecretReference?: string;
  enabled?: boolean;
  endpointUrl: string;
  intervalMs?: number;
  lookbackMs?: number;
  provider: string;
}

export interface UpdateMonitoringProviderBillingFetchConfigurationRequest {
  authSecretReference?: null | string;
  enabled?: boolean;
  endpointUrl?: string;
  intervalMs?: number;
  lookbackMs?: number;
}

export interface MonitoringProviderBillingFetchConfigurationResponse {
  authSecretReference?: string;
  createdAt: string;
  createdBySubject: string;
  enabled: boolean;
  endpointUrl: string;
  id: string;
  intervalMs: number;
  lookbackMs: number;
  provider: string;
  updatedAt: string;
  updatedBySubject: string;
  workspaceId: string;
}

export interface ListMonitoringProviderBillingFetchConfigurationsResponse {
  items: MonitoringProviderBillingFetchConfigurationResponse[];
  nextCursor: null | string;
}

export type MonitoringProviderBillingFetchRunStatus =
  | "failed"
  | "running"
  | "succeeded";

export interface MonitoringProviderBillingFetchRunResponse {
  attemptCount: number;
  billingImportId?: string;
  configurationId: string;
  errorCode?: string;
  finishedAt?: string;
  id: string;
  lastFailedAt?: string;
  lastFailureCode?: string;
  periodEndedAt: string;
  periodStartedAt: string;
  provider: string;
  startedAt: string;
  status: MonitoringProviderBillingFetchRunStatus;
  updatedAt: string;
  workspaceId: string;
}

export interface ListMonitoringProviderBillingFetchRunsResponse {
  items: MonitoringProviderBillingFetchRunResponse[];
  nextCursor: null | string;
}

export interface MonitoringProviderCallResponse {
  billing?: MonitoringProviderBillingRecordResponse;
  currency?: string;
  errorCode?: string;
  finishedAt?: string;
  id: string;
  monitoringRunId: string;
  pricingVersion?: string;
  provider: string;
  providerRequestId?: string;
  requestedUnits: number;
  startedAt: string;
  status: MonitoringProviderCallStatus;
  unitType: string;
  unitPriceMicros?: number;
  updatedAt: string;
  workId: string;
  workspaceId: string;
}

export interface ListMonitoringProviderCallsResponse {
  items: MonitoringProviderCallResponse[];
  nextCursor: null | string;
}

export type LicenseUsageType = "personal" | "commercial" | "both";

export type LicensePaymentStatus =
  | "unpaid"
  | "pending"
  | "paid"
  | "refunded"
  | "waived";

export type LicenseStatus =
  | "draft"
  | "issued"
  | "accepted"
  | "revoked";

export type LicenseEffectivityStatus =
  | "inactive"
  | "scheduled"
  | "active"
  | "expired"
  | "revoked";

export interface LicenseDomainRule {
  domain: string;
  includeSubdomains: boolean;
}

export interface LicenseTerms {
  allowAiTraining: boolean;
  allowMerchandise: boolean;
  allowModification: boolean;
  allowRedistribution: boolean;
  allowSublicensing: boolean;
  amountMicros: string;
  creditRequired: boolean;
  creditText?: string;
  currency: string;
  exclusive: boolean;
  impressionLimit?: number;
  media: string[];
  paymentStatus: LicensePaymentStatus;
  quantityLimit?: number;
  territories: string[];
  usageType: LicenseUsageType;
}

export interface CreateLicenseRequest {
  buyerEmail?: string;
  buyerName: string;
  domains?: LicenseDomainRule[];
  externalReference?: string;
  templateId?: string;
  terms?: LicenseTerms;
  validFrom: string;
  validUntil?: string;
  workId: string;
}

export interface CreateLicenseRenewalRequest {
  buyerEmail?: null | string;
  buyerName?: string;
  domains?: LicenseDomainRule[];
  externalReference?: null | string;
  templateId?: string;
  terms?: LicenseTerms;
  validFrom?: string;
  validUntil?: string;
}

export interface CreateLicenseTemplateRequest {
  defaultValidityDays: number;
  description?: string;
  domains?: LicenseDomainRule[];
  name: string;
  terms: LicenseTerms;
}

export interface UpdateLicenseTemplateRequest {
  defaultValidityDays?: number;
  description?: null | string;
  domains?: LicenseDomainRule[];
  name?: string;
  terms?: LicenseTerms;
}

export interface LicenseTemplateRevisionResponse {
  changedAt: string;
  changedBySubject: string;
  defaultValidityDays: number;
  description?: string;
  domains: LicenseDomainRule[];
  name: string;
  revisionNumber: number;
  terms: LicenseTerms;
}

export interface LicenseTemplateResponse {
  createdAt: string;
  createdBySubject: string;
  currentRevisionNumber: number;
  defaultValidityDays: number;
  description?: string;
  domains: LicenseDomainRule[];
  id: string;
  name: string;
  revisions: LicenseTemplateRevisionResponse[];
  terms: LicenseTerms;
  updatedAt: string;
  workspaceId: string;
}

export interface ListLicenseTemplatesResponse {
  items: LicenseTemplateResponse[];
  nextCursor: null | string;
}

export interface ChangeLicenseStatusRequest {
  note?: string;
  status: Extract<LicenseStatus, "issued" | "accepted" | "revoked">;
}

export interface LicenseResponse {
  acceptedAt?: string;
  acceptedBySubject?: string;
  buyerEmail?: string;
  buyerName: string;
  createdAt: string;
  createdBySubject: string;
  domains: LicenseDomainRule[];
  effectivityStatus: LicenseEffectivityStatus;
  externalReference?: string;
  id: string;
  issuedAt?: string;
  issuedBySubject?: string;
  revisionNumber: number;
  renewedFromLicenseId?: string;
  renewalRootLicenseId: string;
  revokedAt?: string;
  revokedBySubject?: string;
  revocationReason?: string;
  status: LicenseStatus;
  templateId?: string;
  templateRevisionNumber?: number;
  terms: LicenseTerms;
  updatedAt: string;
  validFrom: string;
  validUntil: string;
  workId: string;
  workspaceId: string;
}

export interface ListLicensesResponse {
  items: LicenseResponse[];
  nextCursor: null | string;
}

export interface ListLicenseRenewalsResponse {
  items: LicenseResponse[];
  nextCursor: null | string;
}

export interface ReclassifyLicenseDetectionsResponse {
  authorized: number;
  scanned: number;
}

export type LicenseAcceptanceSessionStatus =
  | "accepted"
  | "cancelled"
  | "expired"
  | "pending";

export interface CreateLicenseAcceptanceSessionRequest {
  expiresInSeconds?: number;
}

export interface AcceptLicenseRequest {
  consent: true;
  signerEmail: string;
  signerName: string;
}

export interface LicenseAcceptanceSessionResponse {
  acceptanceEvidenceSha256?: string;
  acceptedAt?: string;
  acceptedByEmail?: string;
  acceptedByName?: string;
  acceptedClientIp?: string;
  acceptedUserAgent?: string;
  buyerEmail: string;
  consentVersion: "artist-guild-license-clickwrap-v1";
  createdAt: string;
  createdBySubject: string;
  expiresAt: string;
  id: string;
  licenseId: string;
  licenseRevisionNumber: number;
  licenseSnapshotSha256: string;
  signatureMethod: "clickwrap";
  status: LicenseAcceptanceSessionStatus;
  updatedAt: string;
  workspaceId: string;
}

export interface CreateLicenseAcceptanceSessionResponse
  extends LicenseAcceptanceSessionResponse {
  accessToken: string;
  publicPath: string;
}

export interface ListLicenseAcceptanceSessionsResponse {
  items: LicenseAcceptanceSessionResponse[];
  nextCursor: null | string;
}

export type LicenseAcceptanceSnapshot = Omit<
  LicenseRecordSnapshot,
  | "acceptedBySubject"
  | "createdBySubject"
  | "issuedBySubject"
  | "revokedBySubject"
>;

export type PublicLicenseAcceptanceSessionResponse = Omit<
  LicenseAcceptanceSessionResponse,
  "acceptedClientIp" | "acceptedUserAgent" | "createdBySubject"
>;

export interface PublicLicenseAcceptanceViewResponse {
  consentText: string;
  licenseSnapshot: LicenseAcceptanceSnapshot;
  session: PublicLicenseAcceptanceSessionResponse;
  workTitle: string;
}

export type LicenseRecordSnapshot = Omit<
  LicenseResponse,
  "renewalRootLicenseId"
> & {
  renewalRootLicenseId?: string;
};

export interface LicenseDocumentResponse {
  createdAt: string;
  createdBySubject: string;
  documentSha256: string;
  id: string;
  licenseId: string;
  licenseRevisionNumber: number;
  licenseSnapshot: LicenseRecordSnapshot;
  rendererVersion: string;
  workId: string;
  workSnapshot: WorkResponse;
  workspaceId: string;
}

export interface ListLicenseDocumentsResponse {
  items: LicenseDocumentResponse[];
  nextCursor: null | string;
}

export type LicenseSignatureEnvelopeStatus =
  | "completed"
  | "declined"
  | "failed"
  | "pending"
  | "sent"
  | "voided";

export interface LicenseSignatureEnvelopeResponse {
  completedAt?: string;
  completedDocumentSha256?: string;
  completedSignerEmail?: string;
  completedSignerName?: string;
  completionProofId?: string;
  createdAt: string;
  createdBySubject: string;
  declinedAt?: string;
  declineReason?: string;
  failedAt?: string;
  failureCode?: string;
  id: string;
  lastProviderEventAt?: string;
  lastProviderEventId?: string;
  licenseDocumentId: string;
  licenseId: string;
  licenseRevisionNumber: number;
  provider: string;
  providerEnvelopeId: string;
  sentAt?: string;
  signerEmail: string;
  signerName: string;
  status: LicenseSignatureEnvelopeStatus;
  updatedAt: string;
  voidedAt?: string;
  workspaceId: string;
}

export interface ListLicenseSignatureEnvelopesResponse {
  items: LicenseSignatureEnvelopeResponse[];
  nextCursor: null | string;
}

export type LicenseSignatureWebhookStatus = Exclude<
  LicenseSignatureEnvelopeStatus,
  "pending"
>;

export interface LicenseSignatureWebhookRequest {
  completedDocumentSha256?: string;
  completionProofId?: string;
  declineReason?: string;
  envelopeId: string;
  eventId: string;
  failureCode?: string;
  occurredAt: string;
  providerEnvelopeId: string;
  signerEmail?: string;
  signerName?: string;
  status: LicenseSignatureWebhookStatus;
  workspaceId: string;
}

export interface LicenseSignatureWebhookResponse {
  duplicate: boolean;
  envelopeId: string;
  status: LicenseSignatureEnvelopeStatus;
}

export type EvidenceRecordOrigin =
  | "provider_recorded"
  | "system_generated"
  | "user_submitted";

export interface EvidenceManifestRecordOrigins {
  attachments: "user_submitted";
  case: "user_submitted";
  captures: "system_generated";
  detection: "provider_recorded";
  deliveries?: "system_generated";
  files: "system_generated";
  licenses: "user_submitted";
  inboundResponses?: "user_submitted";
  responses: "user_submitted";
  work: "user_submitted";
}

export interface EvidenceManifest {
  attachments: CaseEvidenceAttachmentResponse[];
  case: RightsCaseResponse;
  captures: CaseCaptureResponse[];
  detection: DetectionResponse;
  deliveries?: CaseResponseDeliveryResponse[];
  disclosures: string[];
  files: VaultFileResponse[];
  generatedAt: string;
  generatedBySubject: string;
  inboundResponses?: CaseResponseInboundResponse[];
  licenses: LicenseRecordSnapshot[];
  packageId: string;
  recordOrigins: EvidenceManifestRecordOrigins;
  responses: ApprovedCaseResponseEvidence[];
  schemaVersion: 1;
  work: WorkResponse;
  workspaceId: string;
}

export interface EvidenceManifestIntegrity {
  algorithm: "hmac-sha256";
  keyId: string;
  manifestSha256: string;
  signature: string;
}

export interface EvidencePackageResponse {
  caseId: string;
  createdAt: string;
  createdBySubject: string;
  id: string;
  integrity: EvidenceManifestIntegrity;
  manifest: EvidenceManifest;
  workId: string;
  workspaceId: string;
}

export interface EvidencePackageSummaryResponse {
  caseId: string;
  createdAt: string;
  createdBySubject: string;
  id: string;
  integrity: EvidenceManifestIntegrity;
  workId: string;
  workspaceId: string;
}

export interface ListEvidencePackagesResponse {
  items: EvidencePackageSummaryResponse[];
  nextCursor: null | string;
}

export type NotificationType = "license_expiring";

export type NotificationDeliveryChannel = "email" | "in_app";

export type NotificationDeliveryStatus =
  | "failed"
  | "pending"
  | "sent";

export interface NotificationResolutionResponse {
  at: string;
  licenseId: string;
  type: "license_renewed";
}

export interface NotificationDeliveryResponse {
  attempts: number;
  channel: NotificationDeliveryChannel;
  createdAt: string;
  id: string;
  lastError?: string;
  notificationId: string;
  provider?: string;
  providerMessageId?: string;
  recipientAddress?: string;
  sentAt?: string;
  status: NotificationDeliveryStatus;
  updatedAt: string;
  workspaceId: string;
}

export interface NotificationResponse {
  body: string;
  createdAt: string;
  dedupeKey: string;
  deliveries: NotificationDeliveryResponse[];
  id: string;
  licenseId: string;
  occurredAt: string;
  readAt?: string;
  recipientSubject: string;
  resolution?: NotificationResolutionResponse;
  title: string;
  type: NotificationType;
  validUntil: string;
  workspaceId: string;
}

export interface ListNotificationsResponse {
  items: NotificationResponse[];
  nextCursor: null | string;
}

export interface NotificationPreferenceResponse {
  email?: string;
  licenseExpiryEmail: boolean;
  licenseExpiryInApp: boolean;
  licenseExpiryLeadDays: number;
  subject: string;
  workspaceId: string;
}

export interface UpdateNotificationPreferenceRequest {
  email?: null | string;
  licenseExpiryEmail?: boolean;
  licenseExpiryInApp?: boolean;
  licenseExpiryLeadDays?: number;
}
