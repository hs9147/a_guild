import type {
  SubscriptionLimits,
  SubscriptionPlan,
  SubscriptionRevisionSource,
  SubscriptionStatus,
  SubscriptionUsage,
} from "@artist-guild/contracts";

export interface SubscriptionRecord {
  changedBySubject: string;
  currentRevisionNumber: number;
  effectiveAt: string;
  limits: SubscriptionLimits;
  plan: SubscriptionPlan;
  provider?: string;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  status: SubscriptionStatus;
  updatedAt: string;
  workspaceId: string;
}

export interface SubscriptionRevisionRecord
  extends Omit<SubscriptionRecord, "currentRevisionNumber" | "updatedAt"> {
  provider?: string;
  providerEventId?: string;
  revisionNumber: number;
  source: SubscriptionRevisionSource;
}

export interface ApplySubscriptionProviderEventInput {
  eventId: string;
  limits: SubscriptionLimits;
  occurredAt: string;
  outboxEventId: string;
  payloadSha256: string;
  plan: SubscriptionPlan;
  provider: string;
  providerCustomerId: string;
  providerSubscriptionId: string;
  receivedAt: string;
  status: SubscriptionStatus;
  workspaceId: string;
}

export interface ApplySubscriptionProviderEventResult {
  outcome: "applied" | "duplicate" | "stale";
  record: SubscriptionRecord;
}

export interface SubscriptionRepository {
  applyProviderEvent(
    input: ApplySubscriptionProviderEventInput,
  ): Promise<ApplySubscriptionProviderEventResult>;
  findByWorkspace(workspaceId: string): Promise<SubscriptionRecord | null>;
  findRevisions(
    workspaceId: string,
  ): Promise<SubscriptionRevisionRecord[]>;
  getUsage(
    workspaceId: string,
    monthStart: string,
    now: string,
  ): Promise<SubscriptionUsage>;
  save(record: SubscriptionRecord): Promise<void>;
}
