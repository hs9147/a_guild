import type {
  DetectionResponse,
  ListDetectionsResponse,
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

export function registerMonitoringRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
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
