import type {
  CaseResponseDeliveryResponse,
  CaseResponseInboundResponse,
} from "@artist-guild/contracts";
import type {
  CaseResponseDelivery,
  CaseResponseDeliveryRepository,
  CaseResponseInboundOriginalMessage,
} from "@artist-guild/domain";

export class InMemoryCaseResponseDeliveryRepository
  implements CaseResponseDeliveryRepository
{
  private readonly deliveries = new Map<string, CaseResponseDeliveryResponse>();
  private readonly inbound = new Map<string, CaseResponseInboundResponse>();
  private readonly inboundOriginalMessages = new Map<
    string,
    CaseResponseInboundOriginalMessage
  >();
  private readonly providerEvents = new Set<string>();

  async create(delivery: CaseResponseDelivery) {
    const item = delivery.snapshot();
    const existing = [...this.deliveries.values()].find(
      (candidate) =>
        candidate.workspaceId === item.workspaceId &&
        candidate.responseId === item.responseId &&
        candidate.idempotencyKey === item.idempotencyKey,
    );
    if (existing) return structuredClone(existing);
    this.deliveries.set(item.id, item);
    return structuredClone(item);
  }

  async save(delivery: CaseResponseDelivery, _events = [], providerEventId?: string) {
    const item = delivery.snapshot();
    this.deliveries.set(item.id, item);
    if (providerEventId) this.providerEvents.add(eventKey(item.workspaceId, item.id, providerEventId));
  }

  async findAllByResponse(workspaceId: string, responseId: string) {
    return [...this.deliveries.values()]
      .filter((item) => item.workspaceId === workspaceId && item.responseId === responseId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .map((item) => structuredClone(item));
  }

  async findById(workspaceId: string, deliveryId: string) {
    const item = this.deliveries.get(deliveryId);
    return item?.workspaceId === workspaceId ? structuredClone(item) : null;
  }

  async findByIdempotencyKey(workspaceId: string, responseId: string, key: string) {
    const item = [...this.deliveries.values()].find(
      (candidate) => candidate.workspaceId === workspaceId && candidate.responseId === responseId && candidate.idempotencyKey === key,
    );
    return item ? structuredClone(item) : null;
  }

  async hasProviderEvent(workspaceId: string, deliveryId: string, eventId: string) {
    return this.providerEvents.has(eventKey(workspaceId, deliveryId, eventId));
  }

  async recordInbound(response: CaseResponseInboundResponse) {
    const existing = await this.findInboundByIdempotencyKey(
      response.workspaceId,
      response.deliveryId,
      response.idempotencyKey,
    );
    if (!existing) this.inbound.set(response.id, structuredClone(response));
  }

  async recordProviderInbound(
    response: CaseResponseInboundResponse,
    originalMessageObjectKey: string,
  ) {
    if (!response.providerProof) {
      throw new Error("공급자 수신 이벤트 증명이 필요합니다.");
    }
    const existing = await this.findInboundByProviderEvent(
      response.workspaceId,
      response.providerProof.provider,
      response.providerProof.eventId,
    );
    if (existing) return false;
    this.inbound.set(response.id, structuredClone(response));
    this.inboundOriginalMessages.set(response.id, {
      contentType: response.providerProof.originalMessageContentType,
      inboundResponseId: response.id,
      objectKey: originalMessageObjectKey,
      sha256: response.providerProof.originalMessageSha256,
      sizeBytes: response.providerProof.originalMessageSizeBytes,
      storedAt: response.providerProof.originalMessageStoredAt,
    });
    return true;
  }

  async findInboundOriginalMessage(
    workspaceId: string,
    inboundResponseId: string,
  ) {
    const inbound = this.inbound.get(inboundResponseId);
    const message = this.inboundOriginalMessages.get(inboundResponseId);
    return inbound?.workspaceId === workspaceId && message
      ? structuredClone(message)
      : null;
  }

  async findInboundByIdempotencyKey(workspaceId: string, deliveryId: string, key: string) {
    const item = [...this.inbound.values()].find(
      (candidate) => candidate.workspaceId === workspaceId && candidate.deliveryId === deliveryId && candidate.idempotencyKey === key,
    );
    return item ? structuredClone(item) : null;
  }

  async findInboundByProviderEvent(
    workspaceId: string,
    provider: string,
    eventId: string,
  ) {
    const item = [...this.inbound.values()].find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.providerProof?.provider === provider &&
        candidate.providerProof.eventId === eventId,
    );
    return item ? structuredClone(item) : null;
  }

  async listInbound(workspaceId: string, deliveryId: string) {
    return [...this.inbound.values()]
      .filter((item) => item.workspaceId === workspaceId && item.deliveryId === deliveryId)
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id))
      .map((item) => structuredClone(item));
  }
}

function eventKey(workspaceId: string, deliveryId: string, eventId: string) {
  return `${workspaceId}\u0000${deliveryId}\u0000${eventId}`;
}
