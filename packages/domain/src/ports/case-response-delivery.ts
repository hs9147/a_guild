import type {
  CaseResponseDeliveryResponse,
  CaseResponseInboundResponse,
  CaseResponseRevisionResponse,
  CaseResponseType,
} from "@artist-guild/contracts";

import type { OutboxEvent } from "../events/outbox-event.js";
import type { CaseResponseDelivery } from "../model/case-response-delivery.js";

export interface SendCaseResponseDeliveryInput {
  approvedRevision: CaseResponseRevisionResponse;
  approvedRevisionNumber: number;
  caseId: string;
  deliveryId: string;
  idempotencyKey: string;
  responseId: string;
  responseType: CaseResponseType;
  workspaceId: string;
}

export interface SendCaseResponseDeliveryResult {
  providerMessageId: string;
  submittedAt: string;
}

export interface CaseResponseDeliveryProvider {
  readonly providerId: string;
  send(input: SendCaseResponseDeliveryInput): Promise<SendCaseResponseDeliveryResult>;
}

export class CaseResponseDeliveryProviderError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CaseResponseDeliveryProviderError";
  }
}

export interface CaseResponseDeliveryRepository {
  create(delivery: CaseResponseDelivery, events?: readonly OutboxEvent[]): Promise<CaseResponseDeliveryResponse>;
  findAllByResponse(workspaceId: string, responseId: string): Promise<CaseResponseDeliveryResponse[]>;
  findById(workspaceId: string, deliveryId: string): Promise<CaseResponseDeliveryResponse | null>;
  findByIdempotencyKey(workspaceId: string, responseId: string, key: string): Promise<CaseResponseDeliveryResponse | null>;
  findInboundByIdempotencyKey(workspaceId: string, deliveryId: string, key: string): Promise<CaseResponseInboundResponse | null>;
  hasProviderEvent(workspaceId: string, deliveryId: string, eventId: string): Promise<boolean>;
  listInbound(workspaceId: string, deliveryId: string): Promise<CaseResponseInboundResponse[]>;
  recordInbound(response: CaseResponseInboundResponse, event: OutboxEvent): Promise<void>;
  save(delivery: CaseResponseDelivery, events?: readonly OutboxEvent[], providerEventId?: string): Promise<void>;
}
