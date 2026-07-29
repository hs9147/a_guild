import type {
  CreateMonitoringAllowlistEntryRequest,
  DetectionResponse,
  ListDetectionsResponse,
  ListMonitoringAllowlistEntriesResponse,
  ListMonitoringRunsResponse,
  MonitoringAllowlistEntryResponse,
  MonitoringRunStatus,
  MonitoringRunSummaryResponse,
  RecordDetectionRequest,
  ReviewDetectionRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const recordDetectionSchema = z.object({
  detectedAt: z.iso.datetime().optional(),
  fingerprint: z.string().max(256).optional(),
  imageUrl: z.url().max(2_048).optional(),
  matchType: z.enum(["exact", "partial", "similar"]),
  provider: z.string().min(1).max(100),
  providerResultId: z.string().max(256).optional(),
  providerScore: z.number().finite().optional(),
  sourceUrl: z.url().max(2_048),
  workId: z.string().min(1).max(200),
});
const detectionParamsSchema = z.object({
  detectionId: z.string().min(1).max(200),
});
const listDetectionsSchema = z.object({
  workId: z.string().min(1).max(200).optional(),
});
const reviewDetectionSchema = z.object({
  note: z.string().max(2_000).optional(),
  status: z.enum([
    "authorized",
    "needs_review",
    "suspected_infringement",
    "excluded",
  ]),
});
const createAllowlistEntrySchema = z.object({
  domain: z.string().min(1).max(253),
  includeSubdomains: z.boolean().optional(),
  note: z.string().max(2_000).optional(),
  workId: z.string().min(1).max(200).optional(),
});
const allowlistEntryParamsSchema = z.object({
  entryId: z.string().min(1).max(200),
});
const listAllowlistEntriesSchema = z.object({
  workId: z.string().min(1).max(200).optional(),
});
const listMonitoringRunsSchema = z.object({
  from: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  provider: z.string().min(1).max(100).optional(),
  status: z
    .enum(["completed", "failed", "running", "skipped"])
    .optional(),
  to: z.iso.datetime().optional(),
  workId: z.string().min(1).max(200).optional(),
});
const summarizeMonitoringRunsSchema = listMonitoringRunsSchema.omit({
  limit: true,
  status: true,
});

export function registerMonitoringRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get<{
    Querystring: {
      from?: string;
      limit?: number | string;
      provider?: string;
      status?: MonitoringRunStatus;
      to?: string;
      workId?: string;
    };
  }>(
    "/v1/monitoring/runs",
    async (request): Promise<ListMonitoringRunsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listMonitoringRunsSchema.parse(request.query);
      const items = await context.monitoringRunQueryService.list({
        ...(query.from ? { from: query.from } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.workId ? { workId: query.workId } : {}),
        workspaceId,
      });

      return { items, nextCursor: null };
    },
  );

  app.get<{
    Querystring: {
      from?: string;
      provider?: string;
      to?: string;
      workId?: string;
    };
  }>(
    "/v1/monitoring/runs/summary",
    async (request): Promise<MonitoringRunSummaryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = summarizeMonitoringRunsSchema.parse(request.query);

      return context.monitoringRunQueryService.summarize({
        ...(query.from ? { from: query.from } : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.workId ? { workId: query.workId } : {}),
        workspaceId,
      });
    },
  );

  app.get<{ Querystring: { workId?: string } }>(
    "/v1/monitoring/allowlist",
    async (
      request,
    ): Promise<ListMonitoringAllowlistEntriesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listAllowlistEntriesSchema.parse(request.query);
      const items = await context.monitoringAllowlistService.list(
        workspaceId,
        query.workId,
      );

      return { items, nextCursor: null };
    },
  );

  app.post<{ Body: CreateMonitoringAllowlistEntryRequest }>(
    "/v1/monitoring/allowlist",
    async (
      request,
      reply,
    ): Promise<MonitoringAllowlistEntryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createAllowlistEntrySchema.parse(request.body);
      const result = await context.monitoringAllowlistService.create({
        domain: input.domain,
        ...(input.includeSubdomains !== undefined
          ? { includeSubdomains: input.includeSubdomains }
          : {}),
        ...(input.note ? { note: input.note } : {}),
        ...(input.workId ? { workId: input.workId } : {}),
        workspaceId,
      });

      return reply
        .code(result.created ? 201 : 200)
        .send(result.entry);
    },
  );

  app.delete<{ Params: { entryId: string } }>(
    "/v1/monitoring/allowlist/:entryId",
    async (request, reply): Promise<void> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { entryId } = allowlistEntryParamsSchema.parse(
        request.params,
      );

      await context.monitoringAllowlistService.remove(
        workspaceId,
        entryId,
      );
      return reply.code(204).send();
    },
  );

  app.get<{ Querystring: { workId?: string } }>(
    "/v1/detections",
    async (request): Promise<ListDetectionsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listDetectionsSchema.parse(request.query);
      const items = await context.monitoringService.list(
        workspaceId,
        query.workId,
      );

      return { items, nextCursor: null };
    },
  );

  app.post<{ Body: RecordDetectionRequest }>(
    "/v1/detections",
    async (request, reply): Promise<DetectionResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = recordDetectionSchema.parse(request.body);
      const detection = await context.monitoringService.record({
        ...(input.detectedAt ? { detectedAt: input.detectedAt } : {}),
        ...(input.fingerprint ? { fingerprint: input.fingerprint } : {}),
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
        ...(input.providerResultId
          ? { providerResultId: input.providerResultId }
          : {}),
        ...(input.providerScore !== undefined
          ? { providerScore: input.providerScore }
          : {}),
        matchType: input.matchType,
        provider: input.provider,
        sourceUrl: input.sourceUrl,
        workId: input.workId,
        workspaceId,
      });

      return reply
        .code(detection.occurrenceCount === 1 ? 201 : 200)
        .send(detection);
    },
  );

  app.patch<{
    Body: ReviewDetectionRequest;
    Params: { detectionId: string };
  }>(
    "/v1/detections/:detectionId/review",
    async (request): Promise<DetectionResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { detectionId } = detectionParamsSchema.parse(request.params);
      const input = reviewDetectionSchema.parse(request.body);

      return context.monitoringService.review(
        workspaceId,
        detectionId,
        input.status,
        input.note,
      );
    },
  );
}
