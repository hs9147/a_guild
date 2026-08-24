import type {
  CaseResponseResponse,
  CaseResponseDeliveryWebhookRequest,
  CaseResponseDeliveryResponse,
  CaseResponseInboundResponse,
  CaseResponseInboundWebhookRequest,
  CaseResponseInboundWebhookResponse,
  CreateCaseResponseRequest,
  CreateCaseResponseInboundRequest,
  ListCaseResponseDeliveriesResponse,
  ListCaseResponseInboundResponses,
  ListCaseResponsesResponse,
  RecordCaseResponseDeliveryStatusRequest,
  UpdateCaseResponseRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const responseParamsSchema = z.object({
  responseId: z.string().min(1).max(200),
});
const deliveryParamsSchema = z.object({
  deliveryId: z.string().min(1).max(200),
});
const deliveryWebhookParamsSchema = z.object({ provider: z.string().min(1).max(100) });
const deliveryWebhookSchema = z.object({
  deliveryId: z.string().min(1).max(200),
  eventId: z.string().min(1).max(500),
  occurredAt: z.string().datetime({ offset: true }),
  providerMessageId: z.string().min(1).max(500),
  reason: z.string().min(1).max(2_000).optional(),
  status: z.enum(["bounced", "delivered", "failed"]),
  workspaceId: z.string().min(1).max(200),
});
const inboundWebhookSchema = z.object({
  deliveryId: z.string().min(1).max(200),
  eventId: z.string().min(1).max(500),
  occurredAt: z.string().datetime({ offset: true }),
  providerMessageId: z.string().min(1).max(500),
  rawMessageBase64: z.string().min(4).max(42 * 1024 * 1024),
  workspaceId: z.string().min(1).max(200),
});
const idempotencyHeadersSchema = z.object({
  "idempotency-key": z.string().min(1).max(200),
});
const deliveryStatusSchema = z.object({
  occurredAt: z.string().datetime({ offset: true }).optional(),
  providerEventId: z.string().min(1).max(500),
  reason: z.string().min(1).max(2_000).optional(),
  status: z.enum(["bounced", "delivered", "failed"]),
});
const inboundSchema = z.object({
  body: z.string().min(1).max(20_000),
  channel: z.enum(["email", "other", "platform_form"]),
  idempotencyKey: z.string().min(1).max(200),
  receivedAt: z.string().datetime({ offset: true }).optional(),
  senderAddress: z.string().min(1).max(500),
  senderName: z.string().min(1).max(300).optional(),
  subject: z.string().min(1).max(300).optional(),
});
const contentSchema = z.object({
  body: z.string().min(1).max(20_000),
  channel: z.enum(["email", "other", "platform_form"]),
  recipientAddress: z.string().min(1).max(500),
  recipientName: z.string().min(1).max(300).optional(),
  subject: z.string().min(1).max(300),
});
const createSchema = contentSchema.extend({
  responseType: z.enum([
    "attribution_request",
    "license_offer",
    "takedown_request",
  ]),
});

export function registerCaseResponseRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.post<{ Body: CaseResponseDeliveryWebhookRequest; Params: { provider: string } }>(
    "/v1/webhooks/case-response-deliveries/:provider",
    async (request, reply): Promise<CaseResponseDeliveryResponse> => {
      const { provider } = deliveryWebhookParamsSchema.parse(request.params);
      const verification = await context.caseResponseDeliveryWebhookVerifier.verify({
        payload: request.body,
        provider,
        signature: singleHeader(request.headers["x-case-response-sha256"]),
        timestamp: singleHeader(request.headers["x-case-response-timestamp"]),
      });
      const payload = deliveryWebhookSchema.parse(request.body) as CaseResponseDeliveryWebhookRequest;
      const result = await context.caseResponseDeliveryService.processWebhook(provider, payload, verification.payloadSha256);
      return reply.header("cache-control", "no-store").send(result);
    },
  );
  app.post<{
    Body: CaseResponseInboundWebhookRequest;
    Params: { provider: string };
  }>(
    "/v1/webhooks/case-response-inbound/:provider",
    { bodyLimit: 43 * 1024 * 1024 },
    async (request, reply): Promise<CaseResponseInboundWebhookResponse> => {
      const { provider } = deliveryWebhookParamsSchema.parse(request.params);
      const verification =
        await context.caseResponseDeliveryWebhookVerifier.verify({
          payload: request.body,
          provider,
          signature: singleHeader(
            request.headers["x-case-response-sha256"],
          ),
          timestamp: singleHeader(
            request.headers["x-case-response-timestamp"],
          ),
        });
      const payload = inboundWebhookSchema.parse(
        request.body,
      ) as CaseResponseInboundWebhookRequest;
      const result =
        await context.caseResponseDeliveryService.processInboundWebhook(
          provider,
          payload,
          verification.payloadSha256,
        );
      return reply.header("cache-control", "no-store").send(result);
    },
  );
  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/responses",
    async (request): Promise<ListCaseResponsesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const items = await context.caseResponseService.list(
        workspaceId,
        caseId,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `case-responses:${workspaceId}:${caseId}`,
      );
    },
  );

  app.post<{
    Body: CreateCaseResponseRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/responses",
    async (request, reply): Promise<CaseResponseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = createSchema.parse(request.body);
      const response = await context.caseResponseService.create(
        workspaceId,
        caseId,
        subject,
        {
          body: input.body,
          channel: input.channel,
          recipientAddress: input.recipientAddress,
          ...(input.recipientName
            ? { recipientName: input.recipientName }
            : {}),
          responseType: input.responseType,
          subject: input.subject,
        },
      );
      return reply.code(201).send(response);
    },
  );

  app.get<{ Params: { responseId: string } }>(
    "/v1/case-responses/:responseId",
    async (request): Promise<CaseResponseResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { responseId } = responseParamsSchema.parse(request.params);
      return context.caseResponseService.get(workspaceId, responseId);
    },
  );

  app.patch<{
    Body: UpdateCaseResponseRequest;
    Params: { responseId: string };
  }>(
    "/v1/case-responses/:responseId",
    async (request): Promise<CaseResponseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { responseId } = responseParamsSchema.parse(request.params);
      const input = contentSchema.parse(request.body);
      return context.caseResponseService.revise(
        workspaceId,
        responseId,
        subject,
        {
          body: input.body,
          channel: input.channel,
          recipientAddress: input.recipientAddress,
          ...(input.recipientName
            ? { recipientName: input.recipientName }
            : {}),
          subject: input.subject,
        },
      );
    },
  );

  app.post<{ Params: { responseId: string } }>(
    "/v1/case-responses/:responseId/approve",
    async (request): Promise<CaseResponseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { responseId } = responseParamsSchema.parse(request.params);
      return context.caseResponseService.approve(
        workspaceId,
        responseId,
        subject,
      );
    },
  );

  app.get<{ Params: { responseId: string } }>(
    "/v1/case-responses/:responseId/deliveries",
    async (request): Promise<ListCaseResponseDeliveriesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { responseId } = responseParamsSchema.parse(request.params);
      await context.caseResponseService.get(workspaceId, responseId);
      const items = await context.caseResponseDeliveryService.list(
        workspaceId,
        responseId,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `case-response-deliveries:${workspaceId}:${responseId}`,
      );
    },
  );

  app.post<{ Params: { responseId: string } }>(
    "/v1/case-responses/:responseId/deliveries",
    async (request, reply): Promise<CaseResponseDeliveryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { responseId } = responseParamsSchema.parse(request.params);
      const headers = idempotencyHeadersSchema.parse(request.headers);
      const delivery = await context.caseResponseDeliveryService.send(
        workspaceId,
        responseId,
        headers["idempotency-key"],
      );
      return reply.code(201).send(delivery);
    },
  );

  app.get<{ Params: { deliveryId: string } }>(
    "/v1/case-response-deliveries/:deliveryId",
    async (request): Promise<CaseResponseDeliveryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { deliveryId } = deliveryParamsSchema.parse(request.params);
      return context.caseResponseDeliveryService.get(
        workspaceId,
        deliveryId,
      );
    },
  );

  app.post<{
    Body: RecordCaseResponseDeliveryStatusRequest;
    Params: { deliveryId: string };
  }>(
    "/v1/case-response-deliveries/:deliveryId/status",
    async (request): Promise<CaseResponseDeliveryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { deliveryId } = deliveryParamsSchema.parse(request.params);
      const input = deliveryStatusSchema.parse(request.body);
      return context.caseResponseDeliveryService.recordStatus(
        workspaceId,
        deliveryId,
        {
          providerEventId: input.providerEventId,
          status: input.status,
          ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
          ...(input.reason ? { reason: input.reason } : {}),
        },
      );
    },
  );

  app.get<{ Params: { deliveryId: string } }>(
    "/v1/case-response-deliveries/:deliveryId/inbound-responses",
    async (request): Promise<ListCaseResponseInboundResponses> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { deliveryId } = deliveryParamsSchema.parse(request.params);
      const items = await context.caseResponseDeliveryService.listInbound(
        workspaceId,
        deliveryId,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `case-response-inbound:${workspaceId}:${deliveryId}`,
      );
    },
  );

  app.post<{
    Body: CreateCaseResponseInboundRequest;
    Params: { deliveryId: string };
  }>(
    "/v1/case-response-deliveries/:deliveryId/inbound-responses",
    async (request, reply): Promise<CaseResponseInboundResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { deliveryId } = deliveryParamsSchema.parse(request.params);
      const input = inboundSchema.parse(request.body);
      const inbound = await context.caseResponseDeliveryService.recordInbound(
        workspaceId,
        deliveryId,
        subject,
        {
          body: input.body,
          channel: input.channel,
          idempotencyKey: input.idempotencyKey,
          senderAddress: input.senderAddress,
          ...(input.receivedAt ? { receivedAt: input.receivedAt } : {}),
          ...(input.senderName ? { senderName: input.senderName } : {}),
          ...(input.subject ? { subject: input.subject } : {}),
        },
      );
      return reply.code(201).send(inbound);
    },
  );
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
