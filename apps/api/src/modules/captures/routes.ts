import type {
  CaseCaptureResponse,
  ListCaseCapturesResponse,
  RequestCaseCaptureRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const requestCaptureSchema = z
  .object({
    captureType: z
      .enum(["http_snapshot", "browser_screenshot"])
      .optional(),
    sourceUrl: z.string().url().max(4_096).optional(),
  })
  .default({});

export function registerCaptureRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/captures",
    async (request): Promise<ListCaseCapturesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const items = await context.caseCaptureService.list(
        workspaceId,
        caseId,
      );
      return { items, nextCursor: null };
    },
  );

  app.post<{
    Body: RequestCaseCaptureRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/captures",
    async (request, reply): Promise<CaseCaptureResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = requestCaptureSchema.parse(request.body);
      const capture = await context.caseCaptureService.request(
        workspaceId,
        caseId,
        subject,
        input.sourceUrl,
        input.captureType,
      );
      return reply.code(202).send(capture);
    },
  );
}
