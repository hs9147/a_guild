import type {
  CaseCounterparty,
  CreateCaseRequest,
  ListCasesResponse,
  RightsCaseResponse,
  UpdateCaseDetailsRequest,
  UpdateCaseStatusRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const createCaseSchema = z.object({
  counterparty: z
    .object({
      contactUrl: z.url().max(4_096).optional(),
      email: z.email().max(320).optional(),
      name: z.string().min(1).max(200).optional(),
      platform: z.string().min(1).max(200).optional(),
    })
    .refine((value) => Object.keys(value).length > 0)
    .optional(),
  detectionId: z.string().min(1).max(200),
  note: z.string().max(2_000).optional(),
});
const updateCaseDetailsSchema = z
  .object({
    counterparty: z
      .object({
        contactUrl: z.url().max(4_096).optional(),
        email: z.email().max(320).optional(),
        name: z.string().min(1).max(200).optional(),
        platform: z.string().min(1).max(200).optional(),
      })
      .refine((value) => Object.keys(value).length > 0)
      .nullable()
      .optional(),
    resolution: z
      .object({
        outcome: z.string().min(1).max(2_000),
        reason: z.string().min(1).max(500),
      })
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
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
      const scope = `cases:${workspaceId}`;
      const pageQuery = context.cursorPagination.parseKeysetQuery(
        request.query,
        scope,
      );
      if (pageQuery.legacyOffset !== undefined) {
        return context.cursorPagination.page(
          await context.caseService.list(workspaceId),
          pageQuery,
          scope,
        );
      }
      const items = await context.caseService.listPage({
        ...(pageQuery.after
          ? {
              after: {
                id: pageQuery.after.id,
                updatedAt: pageQuery.after.sortValue,
              },
            }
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
        input.counterparty
          ? compactCounterparty(input.counterparty)
          : undefined,
      );

      return reply.code(existed ? 200 : 201).send(rightsCase);
    },
  );

  app.patch<{
    Body: UpdateCaseDetailsRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/details",
    async (request): Promise<RightsCaseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = updateCaseDetailsSchema.parse(request.body);
      return context.caseService.updateDetails(
        workspaceId,
        caseId,
        {
          ...(input.counterparty !== undefined
            ? {
                counterparty:
                  input.counterparty === null
                    ? null
                    : compactCounterparty(input.counterparty),
              }
            : {}),
          ...(input.resolution ? { resolution: input.resolution } : {}),
        },
        subject,
      );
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

function compactCounterparty(input: {
  contactUrl?: string | undefined;
  email?: string | undefined;
  name?: string | undefined;
  platform?: string | undefined;
}): CaseCounterparty {
  return {
    ...(input.contactUrl ? { contactUrl: input.contactUrl } : {}),
    ...(input.email ? { email: input.email } : {}),
    ...(input.name ? { name: input.name } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
  };
}
