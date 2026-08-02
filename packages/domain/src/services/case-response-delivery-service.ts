import type {
  CreateCaseResponseInboundRequest,
  RecordCaseResponseDeliveryStatusRequest,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { CaseResponseDelivery, createInboundResponse } from "../model/case-response-delivery.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseRepository } from "../ports/case-repository.js";
import type {
  CaseResponseDeliveryProvider,
  CaseResponseDeliveryProviderError,
  CaseResponseDeliveryRepository,
} from "../ports/case-response-delivery.js";
import type { CaseResponseRepository } from "../ports/case-response-repository.js";

export class CaseResponseDeliveryService {
  constructor(
    private readonly cases: CaseRepository,
    private readonly responses: CaseResponseRepository,
    private readonly deliveries: CaseResponseDeliveryRepository,
    private readonly provider: CaseResponseDeliveryProvider,
    private readonly dependencies: RightsCaseDependencies,
  ) {}

  async send(workspaceId: string, responseId: string, idempotencyKey: string) {
    const existing = await this.deliveries.findByIdempotencyKey(workspaceId, responseId, idempotencyKey);
    let delivery: CaseResponseDelivery;
    if (existing) {
      if (existing.status !== "failed") return existing;
      delivery = CaseResponseDelivery.restore(existing);
      delivery.retry(this.dependencies.clock.now());
      await this.deliveries.save(delivery, [this.event(delivery, "case.response.delivery.requested")]);
    } else {
      const response = await this.responses.findById(workspaceId, responseId);
      if (!response) throw new DomainNotFoundError("대응 문서를 찾을 수 없습니다.");
      const rightsCase = await this.cases.findById(workspaceId, response.caseId);
      if (!rightsCase) throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
      if (rightsCase.status !== "contact_prepared") {
        throw new DomainConflictError("연락 준비 완료 사건의 승인 문서만 발송할 수 있습니다.");
      }
      delivery = CaseResponseDelivery.create(
        this.dependencies.ids.next(),
        idempotencyKey,
        this.provider.providerId,
        response,
        this.dependencies.clock.now(),
      );
      const stored = await this.deliveries.create(delivery, [
        this.event(delivery, "case.response.delivery.requested"),
      ]);
      if (stored.id !== delivery.snapshot().id) {
        if (stored.status !== "failed") return stored;
        delivery = CaseResponseDelivery.restore(stored);
        delivery.retry(this.dependencies.clock.now());
        await this.deliveries.save(delivery, [
          this.event(delivery, "case.response.delivery.requested"),
        ]);
      }
    }
    try {
      const snapshot = delivery.snapshot();
      const result = await this.provider.send({
        approvedRevision: snapshot.approvedRevision,
        approvedRevisionNumber: snapshot.approvedRevisionNumber,
        caseId: snapshot.caseId,
        deliveryId: snapshot.id,
        idempotencyKey: snapshot.idempotencyKey,
        responseId: snapshot.responseId,
        responseType: snapshot.responseType,
        workspaceId,
      });
      delivery.submit(result.providerMessageId, result.submittedAt);
      await this.deliveries.save(delivery, [this.event(delivery, "case.response.delivery.submitted")]);
    } catch (error) {
      const typed = error as Partial<CaseResponseDeliveryProviderError>;
      delivery.fail(typed.code ?? "provider_error", error instanceof Error ? error.message : String(error), this.dependencies.clock.now());
      await this.deliveries.save(delivery, [this.event(delivery, "case.response.delivery.failed")]);
    }
    return delivery.snapshot();
  }

  async get(workspaceId: string, deliveryId: string) {
    const item = await this.deliveries.findById(workspaceId, deliveryId);
    if (!item) throw new DomainNotFoundError("대응 발송을 찾을 수 없습니다.");
    return item;
  }

  list(workspaceId: string, responseId: string) {
    return this.deliveries.findAllByResponse(workspaceId, responseId);
  }

  async recordStatus(workspaceId: string, deliveryId: string, request: RecordCaseResponseDeliveryStatusRequest) {
    const delivery = CaseResponseDelivery.restore(await this.get(workspaceId, deliveryId));
    if (await this.deliveries.hasProviderEvent(workspaceId, deliveryId, request.providerEventId)) return delivery.snapshot();
    delivery.recordOutcome(
      request.status,
      request.occurredAt ?? this.dependencies.clock.now().toISOString(),
      request.reason,
    );
    await this.deliveries.save(
      delivery,
      [this.event(delivery, `case.response.delivery.${request.status}` as "case.response.delivery.bounced" | "case.response.delivery.delivered" | "case.response.delivery.failed")],
      request.providerEventId,
    );
    return delivery.snapshot();
  }

  async recordInbound(
    workspaceId: string,
    deliveryId: string,
    recordedBySubject: string,
    input: CreateCaseResponseInboundRequest,
  ) {
    const delivery = await this.get(workspaceId, deliveryId);
    if (delivery.status === "sending" || delivery.status === "failed") {
      throw new DomainConflictError("제출된 발송에만 수신 응답을 기록할 수 있습니다.");
    }
    const existing = await this.deliveries.findInboundByIdempotencyKey(workspaceId, deliveryId, input.idempotencyKey);
    if (existing) return existing;
    const inbound = createInboundResponse(
      this.dependencies.ids.next(), workspaceId, deliveryId, recordedBySubject, input, this.dependencies.clock.now(),
    );
    await this.deliveries.recordInbound(
      inbound,
      createOutboxEvent(
        {
          aggregateId: deliveryId,
          aggregateType: "case_response_delivery",
          occurredAt: inbound.createdAt,
          payload: {
            caseId: delivery.caseId,
            channel: inbound.channel,
            inboundResponseId: inbound.id,
            receivedAt: inbound.receivedAt,
            responseId: delivery.responseId,
          },
          type: "case.response.inbound.recorded",
          workspaceId,
        },
        this.dependencies,
      ),
    );
    return (await this.deliveries.findInboundByIdempotencyKey(
      workspaceId,
      deliveryId,
      input.idempotencyKey,
    )) ?? inbound;
  }

  async listInbound(workspaceId: string, deliveryId: string) {
    await this.get(workspaceId, deliveryId);
    return this.deliveries.listInbound(workspaceId, deliveryId);
  }

  private event(
    delivery: CaseResponseDelivery,
    type:
      | "case.response.delivery.bounced"
      | "case.response.delivery.delivered"
      | "case.response.delivery.failed"
      | "case.response.delivery.requested"
      | "case.response.delivery.submitted",
  ) {
    const snapshot = delivery.snapshot();
    return createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "case_response_delivery",
        occurredAt: snapshot.updatedAt,
        payload: {
          caseId: snapshot.caseId,
          responseId: snapshot.responseId,
          revisionNumber: snapshot.approvedRevisionNumber,
          attempts: snapshot.attempts,
          provider: snapshot.provider,
          providerMessageId: snapshot.providerMessageId,
          failureCode: snapshot.failureCode,
          status: snapshot.status,
        },
        type,
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );
  }
}
