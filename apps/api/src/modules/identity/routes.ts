import type {
  CreateWorkspaceRequest,
  ListWorkspaceMembershipsResponse,
  ListWorkspacesResponse,
  UpsertWorkspaceMembershipRequest,
  WorkspaceMembershipResponse,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const createWorkspaceSchema = z.object({
  name: z.string().min(1).max(200),
});
const workspaceParamsSchema = z.object({
  workspaceId: z.string().min(1).max(200),
});
const membershipParamsSchema = workspaceParamsSchema.extend({
  subject: z.string().min(1).max(512),
});
const upsertMembershipSchema = z.object({
  role: z.enum(["owner", "admin", "editor", "viewer", "support"]),
});

export function registerIdentityRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/workspaces",
    async (request): Promise<ListWorkspacesResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const items = await context.workspaceService.listForSubject(
        principal.subject,
      );

      return { items, nextCursor: null };
    },
  );

  app.post<{ Body: CreateWorkspaceRequest }>(
    "/v1/workspaces",
    async (request, reply): Promise<WorkspaceResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const input = createWorkspaceSchema.parse(request.body);
      const workspace = await context.workspaceService.create({
        name: input.name,
        subject: principal.subject,
      });

      return reply.code(201).send(workspace);
    },
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/memberships",
    async (request): Promise<ListWorkspaceMembershipsResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const items = await context.workspaceService.listMemberships(
        workspaceId,
        principal.subject,
      );

      return { items, nextCursor: null };
    },
  );

  app.put<{
    Body: UpsertWorkspaceMembershipRequest;
    Params: { subject: string; workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/memberships/:subject",
    async (request): Promise<WorkspaceMembershipResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { subject, workspaceId } = membershipParamsSchema.parse(
        request.params,
      );
      const { role } = upsertMembershipSchema.parse(request.body);

      return context.workspaceService.upsertMembership(
        workspaceId,
        principal.subject,
        subject,
        role,
      );
    },
  );
}
