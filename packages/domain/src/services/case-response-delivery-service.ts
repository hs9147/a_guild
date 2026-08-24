import type {
  CaseResponseDeliveryWebhookRequest,
  CaseResponseInboundWebhookRequest,
  CaseResponseInboundWebhookResponse,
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
import type { CaseResponseInboundEmailParser } from "../ports/case-response-inbound-email-parser.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";
import type { CaseEvidenceAttachmentService } from "./case-evidence-attachment-service.js";

export interface CaseResponseInboundProcessingOptions {
  attachments: CaseEvidenceAttachmentService;
  emailParser: CaseResponseInboundEmailParser;
  originalMessageObjects: Pick<VaultObjectStore, "storeObject">;
}

export class CaseResponseDeliveryService {
  constructor(
    private readonly cases: CaseRepository,
    private readonly responses: CaseResponseRepository,
    private readonly deliveries: CaseResponseDeliveryRepository,
    private readonly provider: CaseResponseDeliveryProvider,
    private readonly dependencies: RightsCaseDependencies,
    private readonly inboundOptions?: CaseResponseInboundProcessingOptions,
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

  async recordStatus(workspaceId: string, deliveryId: string, request: RecordCaseResponseDeliveryStatusRequest & { payloadSha256?: string }) {
    const delivery = CaseResponseDelivery.restore(await this.get(workspaceId, deliveryId));
    if (await this.deliveries.hasProviderEvent(workspaceId, deliveryId, request.providerEventId)) return delivery.snapshot();
    delivery.recordOutcome(
      request.status,
      request.occurredAt ?? this.dependencies.clock.now().toISOString(),
      request.reason,
    );
    await this.deliveries.save(
      delivery,
      [this.event(delivery, `case.response.delivery.${request.status}` as "case.response.delivery.bounced" | "case.response.delivery.delivered" | "case.response.delivery.failed", request.payloadSha256)],
      request.providerEventId,
      request.payloadSha256,
    );
    return delivery.snapshot();
  }

  async processWebhook(provider: string, payload: CaseResponseDeliveryWebhookRequest, payloadSha256: string) {
    const delivery = await this.get(payload.workspaceId, payload.deliveryId);
    if (delivery.provider !== provider || delivery.providerMessageId !== payload.providerMessageId) {
      throw new DomainConflictError("대응 발송 공급자 또는 message ID가 일치하지 않습니다.");
    }
    return this.recordStatus(payload.workspaceId, payload.deliveryId, {
      occurredAt: payload.occurredAt,
      payloadSha256,
      providerEventId: payload.eventId,
      ...(payload.reason ? { reason: payload.reason } : {}),
      status: payload.status,
    });
  }

  async processInboundWebhook(
    provider: string,
    payload: CaseResponseInboundWebhookRequest,
    payloadSha256: string,
  ): Promise<CaseResponseInboundWebhookResponse> {
    const options = this.inboundOptions;
    if (!options?.originalMessageObjects.storeObject) {
      throw new DomainConflictError(
        "수신 메일 원본·첨부 처리기가 구성되지 않았습니다.",
      );
    }
    const delivery = await this.get(payload.workspaceId, payload.deliveryId);
    if (
      delivery.provider !== provider ||
      delivery.providerMessageId !== payload.providerMessageId
    ) {
      throw new DomainConflictError(
        "수신 메일 공급자 또는 원 발송 message ID가 일치하지 않습니다.",
      );
    }
    if (delivery.status === "sending" || delivery.status === "failed") {
      throw new DomainConflictError(
        "제출된 발송에만 공급자 수신 메일을 연결할 수 있습니다.",
      );
    }
    const parsed = await options.emailParser.parse(payload.rawMessageBase64);
    const existing = await this.deliveries.findInboundByProviderEvent(
      payload.workspaceId,
      provider,
      payload.eventId,
    );
    if (
      existing?.providerProof &&
      (existing.providerProof.payloadSha256 !== payloadSha256 ||
        existing.providerProof.originalMessageSha256 !==
          parsed.rawMessageSha256)
    ) {
      throw new DomainConflictError(
        "같은 공급자 수신 이벤트 식별자가 다른 원본과 충돌합니다.",
      );
    }
    const inboundId = existing?.id ?? `inbound-${payloadSha256}`;
    const attachmentIds = parsed.attachments.map(
      (_attachment, index) => `${inboundId}-attachment-${index + 1}`,
    );
    const storedAt = this.dependencies.clock.now().toISOString();
    const originalMessageObjectKey = [
      "case-response-inbound-events",
      encodeURIComponent(payload.workspaceId),
      encodeURIComponent(payload.deliveryId),
      encodeURIComponent(inboundId),
      `${parsed.rawMessageSha256}.eml`,
    ].join("/");
    const stored = await options.originalMessageObjects.storeObject({
      body: parsed.rawMessage,
      contentType: "message/rfc822",
      metadata: {
        "delivery-id": payload.deliveryId,
        "inbound-response-id": inboundId,
        "provider-id": provider,
      },
      objectKey: originalMessageObjectKey,
    });
    if (
      stored.sha256 !== parsed.rawMessageSha256 ||
      stored.sizeBytes !== parsed.rawMessage.byteLength
    ) {
      throw new DomainConflictError(
        "수신 메일 원본 저장 결과가 parser 무결성 정보와 일치하지 않습니다.",
      );
    }
    const inbound =
      existing ??
      createInboundResponse(
        inboundId,
        payload.workspaceId,
        payload.deliveryId,
        `case-response-provider:${provider}`,
        {
          body: parsed.body,
          channel: "email",
          idempotencyKey: `provider-event:${payloadSha256}`,
          receivedAt: payload.occurredAt,
          senderAddress: parsed.senderAddress,
          ...(parsed.senderName ? { senderName: parsed.senderName } : {}),
          ...(parsed.subject ? { subject: parsed.subject } : {}),
        },
        this.dependencies.clock.now(),
        {
          attachmentIds,
          providerProof: {
            bodySource: parsed.bodySource,
            bodyTruncated: parsed.bodyTruncated,
            eventId: payload.eventId,
            originalMessageContentType: "message/rfc822",
            originalMessageSha256: parsed.rawMessageSha256,
            originalMessageSizeBytes: parsed.rawMessage.byteLength,
            originalMessageStoredAt: storedAt,
            payloadSha256,
            provider,
          },
          type: "provider_webhook",
        },
      );
    const inserted = existing
      ? false
      : await this.deliveries.recordProviderInbound(
          inbound,
          originalMessageObjectKey,
          createOutboxEvent(
            {
              aggregateId: payload.deliveryId,
              aggregateType: "case_response_delivery",
              occurredAt: inbound.createdAt,
              payload: {
                attachmentCount: attachmentIds.length,
                caseId: delivery.caseId,
                inboundResponseId: inbound.id,
                originalMessageSha256: parsed.rawMessageSha256,
                payloadSha256,
                provider,
                receivedAt: inbound.receivedAt,
                responseId: delivery.responseId,
              },
              type: "case.response.inbound.recorded",
              workspaceId: payload.workspaceId,
            },
            this.dependencies,
          ),
        );
    const persistedInbound = inserted
      ? inbound
      : (await this.deliveries.findInboundByProviderEvent(
          payload.workspaceId,
          provider,
          payload.eventId,
        )) ?? inbound;
    const attachments = await Promise.all(
      parsed.attachments.map((attachment, index) =>
        options.attachments.ingestInboundAttachment(payload.workspaceId, {
          ...attachment,
          attachmentId: attachmentIds[index]!,
          caseId: delivery.caseId,
          inboundResponseId: persistedInbound.id,
          provider,
        }),
      ),
    );
    return {
      attachments,
      duplicate: !inserted,
      inboundResponse: persistedInbound,
    };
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
    providerPayloadSha256?: string,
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
          ...(providerPayloadSha256 ? { providerPayloadSha256 } : {}),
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
