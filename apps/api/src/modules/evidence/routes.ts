import type {
  EvidencePackageResponse,
  ListEvidencePackagesResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const packageParamsSchema = z.object({
  packageId: z.string().min(1).max(200),
});

export function registerEvidenceRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/evidence-packages",
    async (request): Promise<ListEvidencePackagesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const items = await context.evidencePackageService.list(
        workspaceId,
        caseId,
      );

      return { items, nextCursor: null };
    },
  );

  app.post<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/evidence-packages",
    async (request, reply): Promise<EvidencePackageResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const evidencePackage =
        await context.evidencePackageService.createForCase(
          workspaceId,
          caseId,
          subject,
        );

      return reply.code(201).send(evidencePackage);
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/document.pdf",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const bytes = await context.evidencePackageService.renderPdf(
        workspaceId,
        packageId,
        subject,
      );

      return attachment(
        reply,
        `evidence-${packageId}.pdf`,
        "application/pdf",
        evidencePackage.integrity.manifestSha256,
      ).send(Buffer.from(bytes));
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/manifest.json",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const body = await context.evidencePackageService.exportJson(
        workspaceId,
        packageId,
        subject,
      );

      return attachment(
        reply,
        `evidence-${packageId}.json`,
        "application/json; charset=utf-8",
        evidencePackage.integrity.manifestSha256,
      ).send(body);
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/manifest.csv",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const body = await context.evidencePackageService.exportCsv(
        workspaceId,
        packageId,
        subject,
      );

      return attachment(
        reply,
        `evidence-${packageId}.csv`,
        "text/csv; charset=utf-8",
        evidencePackage.integrity.manifestSha256,
      ).send(`\uFEFF${body}`);
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId",
    async (request): Promise<EvidencePackageResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      return context.evidencePackageService.get(workspaceId, packageId);
    },
  );
}

function attachment(
  reply: FastifyReply,
  fileName: string,
  contentType: string,
  etag: string,
): FastifyReply {
  return reply
    .header("cache-control", "private, no-store")
    .header("content-disposition", `attachment; filename="${fileName}"`)
    .header("content-type", contentType)
    .header("etag", `"${etag}"`)
    .header("x-content-type-options", "nosniff");
}
