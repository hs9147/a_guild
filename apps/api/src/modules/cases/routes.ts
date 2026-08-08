import type {
  CreateCaseRequest,
  ListCasesResponse,
  RightsCaseResponse,
  UpdateCaseStatusRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const createCaseSchema = z.object({
  detectionId: z.string().min(1).max(200),
  note: z.string().max(2_000).optional(),
});
const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const updateCaseStatusSchema = z.object({
  note: z.string().max(2_000).optional(),
  status: z.enum([
    "new",
    "reviewing",
    "contact_prepared",
    "sent",
    "waiting",
    "resolved",
    "closed_no_action",
  ]),
});

export function registerCaseRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/cases",
    async (request): Promise<ListCasesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const items = await context.caseService.list(workspaceId);

      return { items, nextCursor: null };
    },
  );

  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId",
    async (request): Promise<RightsCaseResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      return context.caseService.get(workspaceId, caseId);
    },
  );

  app.post<{ Body: CreateCaseRequest }>(
    "/v1/cases",
    async (request, reply): Promise<RightsCaseResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createCaseSchema.parse(request.body);
      const existingCases = await context.caseService.list(workspaceId);
      const existed = existingCases.some(
        (rightsCase) => rightsCase.detectionId === input.detectionId,
      );
      const rightsCase = await context.caseService.createFromDetection(
        workspaceId,
        input.detectionId,
        input.note,
      );

      return reply.code(existed ? 200 : 201).send(rightsCase);
    },
  );

  app.patch<{
    Body: UpdateCaseStatusRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/status",
    async (request): Promise<RightsCaseResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = updateCaseStatusSchema.parse(request.body);

      return context.caseService.changeStatus(
        workspaceId,
        caseId,
        input.status,
        input.note,
      );
    },
  );
}
