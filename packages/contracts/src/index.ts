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
  status: "skeleton" | "planned";
}

export interface CapabilitiesResponse {
  architecture: "modular-monolith";
  capabilities: SystemCapability[];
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
  workId: string;
}
