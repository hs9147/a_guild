import type {
  ListWorkspaceSubscriptionRevisionsResponse,
  SubscriptionProviderWebhookRequest,
  SubscriptionProviderWebhookResponse,
  WorkspaceSubscriptionResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import type { FastifyRequest } from "fastify";
import { Readable } from "node:stream";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const providerParamsSchema = z.object({
  provider: z.string().min(1).max(100),
});
const limitsSchema = z.object({
  maxMonthlyMonitoringRuns: z.number().int().nonnegative().optional(),
  maxStorageBytes: z.number().int().positive().safe().optional(),
  maxWorks: z.number().int().positive().safe().optional(),
  minimumMonitoringIntervalMinutes: z.number().int().min(60).max(43_200),
}).strict();
const webhookSchema = z.object({
  eventId: z.string().min(1).max(500),
  limits: limitsSchema,
  occurredAt: z.iso.datetime({ offset: true }),
  plan: z.enum(["free", "creator", "pro", "studio", "custom"]),
  providerCustomerId: z.string().min(1).max(500),
  providerSubscriptionId: z.string().min(1).max(500),
  status: z.enum(["trialing", "active", "past_due", "canceled"]),
  workspaceId: z.string().min(1).max(200),
}).strict();
const rawWebhookPayloads = new WeakMap<FastifyRequest, Uint8Array>();

export function registerSubscriptionRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/subscription",
    async (request): Promise<WorkspaceSubscriptionResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      return context.subscriptionService.get(workspaceId, subject);
    },
  );

  app.get(
    "/v1/subscription/revisions",
    async (request): Promise<ListWorkspaceSubscriptionRevisionsResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      return context.subscriptionService.listRevisions(workspaceId, subject);
    },
  );

  app.post<{
    Body: SubscriptionProviderWebhookRequest;
    Params: { provider: string };
  }>(
    "/v1/webhooks/subscriptions/:provider",
    {
      preParsing: async (request, _reply, payload) => {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of payload) {
          const bytes = Buffer.from(chunk);
          total += bytes.byteLength;
          if (total > 1024 * 1024) {
            throw new Error("구독 webhook 원문 크기 제한을 초과했습니다.");
          }
          chunks.push(bytes);
        }
        const rawPayload = Buffer.concat(chunks);
        rawWebhookPayloads.set(request, rawPayload);
        return Readable.from(rawPayload);
      },
    },
    async (request, reply): Promise<SubscriptionProviderWebhookResponse> => {
      const { provider } = providerParamsSchema.parse(request.params);
      const rawPayload = rawWebhookPayloads.get(request);
      const verification = await context.subscriptionWebhookVerifier.verify({
        payload: request.body,
        provider,
        ...(rawPayload ? { rawPayload } : {}),
        signature:
          singleHeader(request.headers["stripe-signature"]) ??
          singleHeader(request.headers["x-subscription-signature-sha256"]),
        timestamp: singleHeader(request.headers["x-subscription-signature-timestamp"]),
      });
      if (verification.ignored) {
        return reply
          .header("cache-control", "no-store")
          .send({ outcome: "ignored" });
      }
      const payload = webhookSchema.parse(
        verification.normalizedPayload ?? request.body,
      ) as SubscriptionProviderWebhookRequest;
      const result = await context.subscriptionService.processProviderWebhook(
        provider,
        payload,
        verification.payloadSha256,
      );
      return reply.header("cache-control", "no-store").send(result);
    },
  );
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
