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

export interface CreateWorkspaceRequest {
  name: string;
}

export interface WorkspaceResponse {
  createdAt: string;
  createdBySubject: string;
  id: string;
  name: string;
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

export type WorkStatus = "draft" | "active" | "archived";

export interface CreateWorkRequest {
  createdAt?: string;
  description?: string;
  title: string;
}

export interface WorkResponse {
  createdAt: string;
  description?: string;
  id: string;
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

export interface MonitoringProviderBillingRecordResponse {
  amountMicros?: string;
  billableUnits: number;
  createdAt: string;
  createdBySubject: string;
  currency?: string;
  id: string;
  monitoringProviderCallId: string;
  note?: string;
  providerReference?: string;
  reconciledAt: string;
  status: MonitoringProviderBillingStatus;
  workspaceId: string;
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

export interface MonitoringProviderCallResponse {
  billing?: MonitoringProviderBillingRecordResponse;
  currency?: string;
  errorCode?: string;
  finishedAt?: string;
  id: string;
  monitoringRunId: string;
  pricingVersion?: string;
  provider: string;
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
