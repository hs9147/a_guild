import type {
  CreateWorkRequest,
  ListWorksResponse,
  UpdateWorkMetadataRequest,
  UpdateWorkStatusRequest,
  WorkResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const createWorkSchema = z.object({
  authoredAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime().optional(),
  description: z.string().max(2_000).optional(),
  firstPublishedAt: z.iso.datetime().optional(),
  publicationUrls: z.array(z.string().min(1).max(4_096)).max(20).optional(),
  title: z.string().min(1).max(200),
});
const workParamsSchema = z.object({
  workId: z.string().min(1).max(200),
});
const updateWorkStatusSchema = z.object({
  status: z.enum(["draft", "active", "archived"]),
});
const updateWorkMetadataSchema = z
  .object({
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
    const items = await context.workService.list(workspaceId);

    return {
      items,
      nextCursor: null,
    };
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
          ...(input.authoredAt ? { authoredAt: input.authoredAt } : {}),
          ...(input.createdAt ? { createdAt: input.createdAt } : {}),
          ...(input.description ? { description: input.description } : {}),
          ...(input.firstPublishedAt
            ? { firstPublishedAt: input.firstPublishedAt }
            : {}),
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
}
