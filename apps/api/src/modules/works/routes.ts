import type {
  CreateWorkRequest,
  ListWorksResponse,
  UpdateWorkStatusRequest,
  WorkResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const createWorkSchema = z.object({
  createdAt: z.iso.datetime().optional(),
  description: z.string().max(2_000).optional(),
  title: z.string().min(1).max(200),
});
const workParamsSchema = z.object({
  workId: z.string().min(1).max(200),
});
const updateWorkStatusSchema = z.object({
  status: z.enum(["draft", "active", "archived"]),
});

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
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createWorkSchema.parse(request.body);
      const work = await context.workService.create({
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
        ...(input.description ? { description: input.description } : {}),
        title: input.title,
        workspaceId,
      });

      return reply.code(201).send(work);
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
