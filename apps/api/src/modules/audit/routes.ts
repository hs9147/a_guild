import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";
import { requireWorkspaceId } from "../../auth/workspace-access.js";

const querySchema = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
});

export function registerAuditRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/exports/workspace-data.ndjson",
    async (request, reply) => {
      const principal = await context.workspaceAccess.authenticate(request);
      const workspaceId = requireWorkspaceId(request);
      const generated = await context.workspaceDataExportService.generate({
        subject: principal.subject,
        workspaceId,
      });
      return reply
        .header("cache-control", "private, no-store")
        .header("content-disposition", `attachment; filename="${generated.fileName}"`)
        .header("content-type", generated.contentType)
        .header("x-content-type-options", "nosniff")
        .header("x-data-export-id", generated.id)
        .header("x-content-sha256", generated.contentSha256)
        .send(Buffer.from(generated.bytes));
    },
  );
  app.get<{ Querystring: { from: string; to: string } }>(
    "/v1/audit-events/export.ndjson",
    async (request, reply) => {
      const principal = await context.workspaceAccess.authenticate(request);
      const workspaceId = requireWorkspaceId(request);
      const query = querySchema.parse(request.query);
      const generated = await context.auditExportService.generate({
        from: query.from,
        subject: principal.subject,
        to: query.to,
        workspaceId,
      });
      return reply
        .header("cache-control", "no-store")
        .header("content-disposition", `attachment; filename="${generated.fileName}"`)
        .header("content-type", generated.contentType)
        .header("x-content-type-options", "nosniff")
        .header("x-audit-export-id", generated.record.id)
        .header("x-content-sha256", generated.record.contentSha256)
        .send(Buffer.from(generated.bytes));
    },
  );
}
