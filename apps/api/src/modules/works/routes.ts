import type {
  CreateWorkRequest,
  ListWorksResponse,
  UpdateWorkMetadataRequest,
  UpdateWorkMonitoringRequest,
  UpdateWorkStatusRequest,
  WorkResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { WORK_MEDIA } from "@artist-guild/contracts";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const aiDisclosureSchema = z.object({
  classification: z.enum([
    "human",
    "ai_assisted",
    "ai_generated",
    "mixed",
    "not_declared",
  ]),
  processNote: z.string().max(2_000).nullable().optional(),
  tools: z.array(z.string().min(1).max(100)).max(20).optional(),
});

const contributorsSchema = z.array(z.object({
  displayName: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(100),
}).strict()).max(50);

const createWorkSchema = z.object({
  medium: z.enum(WORK_MEDIA).optional(),
  contributors: contributorsSchema.optional(),
  aiDisclosure: aiDisclosureSchema.optional(),
  authoredAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime().optional(),
  description: z.string().max(2_000).optional(),
  firstPublishedAt: z.iso.datetime().optional(),
  monitoring: z
    .object({
      enabled: z.boolean(),
      intervalMinutes: z.number().int().min(60).max(43_200),
    })
    .optional(),
  publicationUrls: z.array(z.string().min(1).max(4_096)).max(20).optional(),
  title: z.string().min(1).max(200),
});
const workParamsSchema = z.object({
  workId: z.string().min(1).max(200),
});
const updateWorkStatusSchema = z.object({
  status: z.enum(["draft", "active", "archived"]),
});
const updateWorkMonitoringSchema = z.object({
  enabled: z.boolean(),
  intervalMinutes: z.number().int().min(60).max(43_200),
});
const updateWorkMetadataSchema = z
  .object({
    medium: z.enum(WORK_MEDIA).optional(),
    contributors: contributorsSchema.optional(),
    aiDisclosure: aiDisclosureSchema.optional(),
    authoredAt: z.iso.datetime().nullable().optional(),
    description: z.string().max(2_000).nullable().optional(),
    firstPublishedAt: z.iso.datetime().nullable().optional(),
    publicationUrls: z.array(z.string().min(1).max(4_096)).max(20).optional(),
    title: z.string().min(1).max(200).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export function registerWorkRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get("/v1/works", async (request): Promise<ListWorksResponse> => {
    const { workspaceId } =
      await context.workspaceAccess.requireWorkspacePermission(
        request,
        "read",
      );
    const scope = `works:${workspaceId}`;
    const pageQuery = context.cursorPagination.parseKeysetQuery(request.query, scope);
    if (pageQuery.legacyOffset !== undefined) {
      return context.cursorPagination.page(
        await context.workService.list(workspaceId),
        pageQuery,
        scope,
      );
    }
    const items = await context.workService.listPage({
      ...(pageQuery.after
        ? { after: { id: pageQuery.after.id, updatedAt: pageQuery.after.sortValue } }
        : {}),
      limit: pageQuery.limit + 1,
      workspaceId,
    });
    return context.cursorPagination.keysetPage(
      items,
      pageQuery,
      scope,
      (item) => ({ id: item.id, sortValue: item.updatedAt }),
    );
  });

  app.post<{ Body: CreateWorkRequest }>(
    "/v1/works",
    async (request, reply): Promise<WorkResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createWorkSchema.parse(request.body);
      const work = await context.workService.create(
        {
          ...(input.medium !== undefined ? { medium: input.medium } : {}),
          ...(input.contributors !== undefined ? { contributors: input.contributors } : {}),
          ...(input.aiDisclosure
            ? {
                aiDisclosure: {
                  classification: input.aiDisclosure.classification,
                  ...(input.aiDisclosure.processNote !== undefined
                    ? { processNote: input.aiDisclosure.processNote }
                    : {}),
                  ...(input.aiDisclosure.tools !== undefined
                    ? { tools: input.aiDisclosure.tools }
                    : {}),
                },
              }
            : {}),
          ...(input.authoredAt ? { authoredAt: input.authoredAt } : {}),
          ...(input.createdAt ? { createdAt: input.createdAt } : {}),
          ...(input.description ? { description: input.description } : {}),
          ...(input.firstPublishedAt
            ? { firstPublishedAt: input.firstPublishedAt }
            : {}),
          ...(input.monitoring ? { monitoring: input.monitoring } : {}),
          ...(input.publicationUrls !== undefined
            ? { publicationUrls: input.publicationUrls }
            : {}),
          title: input.title,
          workspaceId,
        },
        subject,
      );

      return reply.code(201).send(work);
    },
  );

  app.get<{ Params: { workId: string } }>(
    "/v1/works/:workId",
    async (request): Promise<WorkResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { workId } = workParamsSchema.parse(request.params);
      return context.workService.get(workspaceId, workId);
    },
  );

  app.patch<{
    Body: UpdateWorkMetadataRequest;
    Params: { workId: string };
  }>(
    "/v1/works/:workId",
    async (request): Promise<WorkResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { workId } = workParamsSchema.parse(request.params);
      const input = updateWorkMetadataSchema.parse(request.body);
      return context.workService.reviseMetadata(
        workspaceId,
        workId,
        subject,
        {
          ...(input.medium !== undefined ? { medium: input.medium } : {}),
          ...(input.contributors !== undefined ? { contributors: input.contributors } : {}),
          ...(input.aiDisclosure !== undefined
            ? {
                aiDisclosure: {
                  classification: input.aiDisclosure.classification,
                  ...(input.aiDisclosure.processNote !== undefined
                    ? { processNote: input.aiDisclosure.processNote }
                    : {}),
                  ...(input.aiDisclosure.tools !== undefined
                    ? { tools: input.aiDisclosure.tools }
                    : {}),
                },
              }
            : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.authoredAt !== undefined
            ? { authoredAt: input.authoredAt }
            : {}),
          ...(input.firstPublishedAt !== undefined
            ? { firstPublishedAt: input.firstPublishedAt }
            : {}),
          ...(input.publicationUrls !== undefined
            ? { publicationUrls: input.publicationUrls }
            : {}),
        },
      );
    },
  );

  app.patch<{
    Body: UpdateWorkStatusRequest;
    Params: { workId: string };
  }>(
    "/v1/works/:workId/status",
    async (request): Promise<WorkResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { workId } = workParamsSchema.parse(request.params);
      const { status } = updateWorkStatusSchema.parse(request.body);

      return context.workService.changeStatus(
        workspaceId,
        workId,
        status,
      );
    },
  );

  app.patch<{
    Body: UpdateWorkMonitoringRequest;
    Params: { workId: string };
  }>(
    "/v1/works/:workId/monitoring",
    async (request): Promise<WorkResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { workId } = workParamsSchema.parse(request.params);
      const input = updateWorkMonitoringSchema.parse(request.body);
      return context.workService.configureMonitoring(
        workspaceId,
        workId,
        subject,
        input,
      );
    },
  );
}
