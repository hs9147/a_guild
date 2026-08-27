import type {
  AuthenticationAssuranceResponse,
  CreateWorkspaceRequest,
  CreateWorkspaceEmailInvitationRequest,
  CreateWorkspaceEmailInvitationResponse,
  AcceptWorkspaceEmailInvitationRequest,
  ListWorkspaceEmailInvitationsResponse,
  ListWorkspaceEmailInvitationDeliveriesResponse,
  RetryWorkspaceEmailInvitationDeliveryRequest,
  WorkspaceEmailInvitationDeliveryResponse,
  CreateWorkspaceSupportAccessGrantRequest,
  ListWorkspaceSupportAccessGrantsResponse,
  CreateWorkspaceRetentionPolicyRequest,
  ListWorkspaceRetentionPoliciesResponse,
  ListWorkspaceMembershipsResponse,
  ListWorkspacesResponse,
  UpsertWorkspaceMembershipRequest,
  CreateWorkspaceDeletionRequest,
  ListWorkspaceDeletionRequestsResponse,
  WorkspaceDeletionRequestResponse,
  WorkspaceEmailInvitationResponse,
  WorkspaceSupportAccessGrantResponse,
  WorkspaceRetentionPolicyResponse,
  WorkspaceMembershipResponse,
  WorkspaceOwnershipTransferResponse,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";
import { HttpRequestError } from "../../http-errors.js";

const createWorkspaceSchema = z.object({
  name: z.string().min(1).max(200),
  // **불투명 참조다.** 모양만 보고 그 너머는 묻지 않는다 — 유효한 파티인지
  // 물으려면 society에 표면이 필요하고, 그 결합은 "a_guild는 참조 제공자"라는
  // 계약과 어긋난다(ecosystem-position.md).
  partyRef: z.string().min(1).max(200),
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
const inviteMembershipSchema = z.object({
  role: z.enum(["admin", "editor", "viewer", "support"]),
  subject: z.string().trim().min(1).max(512),
});
const emailInvitationSchema = z.object({
  email: z.string().trim().email().max(320),
  expiresInSeconds: z.number().int().min(60).optional(),
  role: z.enum(["admin", "editor", "viewer", "support"]),
});
const acceptEmailInvitationSchema = z.object({
  accessToken: z.string().trim().min(43).max(512),
});
const emailInvitationParamsSchema = workspaceParamsSchema.extend({
  invitationId: z.string().min(1).max(200),
});
const supportAccessGrantSchema = z.object({
  expiresInSeconds: z.number().int().min(60).optional(),
  reason: z.string().trim().min(1).max(1_000),
  supportSubject: z.string().trim().min(1).max(500),
});
const supportAccessGrantParamsSchema = workspaceParamsSchema.extend({
  grantId: z.string().min(1).max(200),
});
const retentionPolicySchema = z.object({
  activeLicenseRetentionDays: z.number().int().min(1).max(36_500),
  changeReason: z.string().trim().min(1).max(1_000),
  confirmation: z.string().min(1).max(200),
  evidencePackageRetentionDays: z.number().int().min(1).max(36_500),
  licenseDocumentRetentionDays: z.number().int().min(1).max(36_500),
  version: z.string().trim().min(1).max(100),
});
const transferOwnershipSchema = z.object({
  confirmation: z.string().min(1).max(200),
  newOwnerSubject: z.string().trim().min(1).max(512),
});
const deletionParamsSchema = workspaceParamsSchema.extend({
  requestId: z.string().min(1).max(200),
});
const createDeletionSchema = z.object({
  confirmation: z.string().min(1).max(200),
});

export function registerIdentityRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/auth/session",
    async (request): Promise<AuthenticationAssuranceResponse> =>
      context.workspaceAccess.authenticationAssurance(request),
  );

  app.get(
    "/v1/workspaces",
    async (request): Promise<ListWorkspacesResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const items = await context.workspaceService.listForSubject(
        principal.subject,
      );

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `workspaces:${principal.subject}`,
      );
    },
  );

  app.post<{ Body: CreateWorkspaceRequest }>(
    "/v1/workspaces",
    async (request, reply): Promise<WorkspaceResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const input = createWorkspaceSchema.parse(request.body);
      const workspace = await context.workspaceService.create({
        name: input.name,
        partyRef: input.partyRef,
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

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `workspace-memberships:${workspaceId}`,
      );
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

  app.post<{
    Body: { role: "admin" | "editor" | "support" | "viewer"; subject: string };
    Params: { workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/membership-invitations",
    async (request, reply): Promise<WorkspaceMembershipResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const input = inviteMembershipSchema.parse(request.body);
      const existing = await context.workspaceService.listMemberships(
        workspaceId,
        principal.subject,
      );
      const membership = await context.workspaceService.upsertMembership(
        workspaceId,
        principal.subject,
        input.subject,
        input.role,
      );
      return reply
        .code(existing.some((item) => item.subject === input.subject) ? 200 : 201)
        .send(membership);
    },
  );

  app.get<{
    Params: { invitationId: string; workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/email-invitations/:invitationId/deliveries",
    async (request): Promise<ListWorkspaceEmailInvitationDeliveriesResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { invitationId, workspaceId } =
        emailInvitationParamsSchema.parse(request.params);
      const items =
        await context.workspaceEmailInvitationService.listDeliveries(
          workspaceId,
          invitationId,
          principal.subject,
        );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `workspace-email-invitation-deliveries:${workspaceId}:${invitationId}`,
      );
    },
  );

  app.post<{
    Body: RetryWorkspaceEmailInvitationDeliveryRequest;
    Params: { invitationId: string; workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/email-invitations/:invitationId/deliveries",
    async (request, reply): Promise<WorkspaceEmailInvitationDeliveryResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { invitationId, workspaceId } =
        emailInvitationParamsSchema.parse(request.params);
      const { accessToken } = acceptEmailInvitationSchema.parse(request.body);
      const delivery =
        await context.workspaceEmailInvitationService.retryDelivery({
          accessToken,
          invitationId,
          subject: principal.subject,
          workspaceId,
        });
      return reply.header("cache-control", "no-store").code(201).send(delivery);
    },
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/email-invitations",
    async (request): Promise<ListWorkspaceEmailInvitationsResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const items = await context.workspaceEmailInvitationService.list(
        workspaceId,
        principal.subject,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `workspace-email-invitations:${workspaceId}`,
      );
    },
  );

  app.post<{
    Body: CreateWorkspaceEmailInvitationRequest;
    Params: { workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/email-invitations",
    async (request, reply): Promise<CreateWorkspaceEmailInvitationResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const input = emailInvitationSchema.parse(request.body);
      const invitation = await context.workspaceEmailInvitationService.create({
        email: input.email,
        ...(input.expiresInSeconds !== undefined
          ? { expiresInSeconds: input.expiresInSeconds }
          : {}),
        role: input.role,
        subject: principal.subject,
        workspaceId,
      });
      return reply.header("cache-control", "no-store").code(201).send(invitation);
    },
  );

  app.post<{
    Body: AcceptWorkspaceEmailInvitationRequest;
    Params: { invitationId: string; workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/email-invitations/:invitationId/accept",
    async (request): Promise<WorkspaceMembershipResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      if (!principal.email) {
        throw new HttpRequestError(
          403,
          "authenticated_email_required",
          "OIDC 이메일 클레임이 필요합니다.",
        );
      }
      const { invitationId, workspaceId } = emailInvitationParamsSchema.parse(request.params);
      const { accessToken } = acceptEmailInvitationSchema.parse(request.body);
      return context.workspaceEmailInvitationService.accept({
        accessToken,
        email: principal.email,
        invitationId,
        subject: principal.subject,
        workspaceId,
      });
    },
  );

  app.delete<{
    Params: { invitationId: string; workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/email-invitations/:invitationId",
    async (request): Promise<WorkspaceEmailInvitationResponse> => {
      const principal = await context.workspaceAccess.requireRecentStepUp(request);
      const { invitationId, workspaceId } = emailInvitationParamsSchema.parse(request.params);
      return context.workspaceEmailInvitationService.cancel({
        invitationId,
        subject: principal.subject,
        workspaceId,
      });
    },
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/retention-policies",
    async (request): Promise<ListWorkspaceRetentionPoliciesResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const items = await context.workspaceRetentionPolicyService.list(workspaceId, principal.subject);
      return context.cursorPagination.page(items, context.cursorPagination.parseQuery(request.query), `workspace-retention-policies:${workspaceId}`);
    },
  );

  app.post<{ Body: CreateWorkspaceRetentionPolicyRequest; Params: { workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/retention-policies",
    async (request, reply): Promise<WorkspaceRetentionPolicyResponse> => {
      const principal = await context.workspaceAccess.requireRecentStepUp(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const input = retentionPolicySchema.parse(request.body);
      return reply.code(201).send(await context.workspaceRetentionPolicyService.create({ ...input, subject: principal.subject, workspaceId }));
    },
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/support-access-grants",
    async (request): Promise<ListWorkspaceSupportAccessGrantsResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const items = await context.workspaceSupportAccessService.list(
        workspaceId,
        principal.subject,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `workspace-support-access-grants:${workspaceId}`,
      );
    },
  );

  app.post<{
    Body: CreateWorkspaceSupportAccessGrantRequest;
    Params: { workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/support-access-grants",
    async (request, reply): Promise<WorkspaceSupportAccessGrantResponse> => {
      const principal = await context.workspaceAccess.requireRecentStepUp(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const input = supportAccessGrantSchema.parse(request.body);
      const grant = await context.workspaceSupportAccessService.create({
        ...(input.expiresInSeconds !== undefined
          ? { expiresInSeconds: input.expiresInSeconds }
          : {}),
        reason: input.reason,
        subject: principal.subject,
        supportSubject: input.supportSubject,
        workspaceId,
      });
      return reply.code(201).send(grant);
    },
  );

  app.delete<{
    Params: { grantId: string; workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/support-access-grants/:grantId",
    async (request): Promise<WorkspaceSupportAccessGrantResponse> => {
      const principal = await context.workspaceAccess.requireRecentStepUp(request);
      const { grantId, workspaceId } = supportAccessGrantParamsSchema.parse(request.params);
      return context.workspaceSupportAccessService.revoke({
        grantId,
        subject: principal.subject,
        workspaceId,
      });
    },
  );

  app.delete<{ Params: { subject: string; workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/memberships/:subject",
    async (request, reply): Promise<void> => {
      const principal = await context.workspaceAccess.requireRecentStepUp(request);
      const { subject, workspaceId } = membershipParamsSchema.parse(request.params);
      await context.workspaceService.removeMembership(
        workspaceId,
        principal.subject,
        subject,
      );
      return reply.code(204).send();
    },
  );

  app.post<{
    Body: { confirmation: string; newOwnerSubject: string };
    Params: { workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/owner-transfer",
    async (request): Promise<WorkspaceOwnershipTransferResponse> => {
      const principal = await context.workspaceAccess.requireRecentStepUp(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const input = transferOwnershipSchema.parse(request.body);
      return context.workspaceService.transferOwnership(
        workspaceId,
        principal.subject,
        input.newOwnerSubject,
        input.confirmation,
      );
    },
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/deletion-requests",
    async (request): Promise<ListWorkspaceDeletionRequestsResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const items = await context.workspaceDeletionService.list(
        workspaceId,
        principal.subject,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `workspace-deletions:${workspaceId}`,
      );
    },
  );

  app.post<{
    Body: CreateWorkspaceDeletionRequest;
    Params: { workspaceId: string };
  }>(
    "/v1/workspaces/:workspaceId/deletion-requests",
    async (request, reply): Promise<WorkspaceDeletionRequestResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { workspaceId } = workspaceParamsSchema.parse(request.params);
      const { confirmation } = createDeletionSchema.parse(request.body);
      const deletion = await context.workspaceDeletionService.request(
        workspaceId,
        principal.subject,
        confirmation,
      );
      return reply.code(201).send(deletion);
    },
  );

  app.get<{ Params: { requestId: string; workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/deletion-requests/:requestId",
    async (request): Promise<WorkspaceDeletionRequestResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { requestId, workspaceId } = deletionParamsSchema.parse(request.params);
      return context.workspaceDeletionService.get(
        workspaceId,
        requestId,
        principal.subject,
      );
    },
  );

  app.post<{ Params: { requestId: string; workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/deletion-requests/:requestId/cancel",
    async (request): Promise<WorkspaceDeletionRequestResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { requestId, workspaceId } = deletionParamsSchema.parse(request.params);
      return context.workspaceDeletionService.cancel(
        workspaceId,
        requestId,
        principal.subject,
      );
    },
  );

  app.post<{ Params: { requestId: string; workspaceId: string } }>(
    "/v1/workspaces/:workspaceId/deletion-requests/:requestId/execute",
    async (request): Promise<WorkspaceDeletionRequestResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const { requestId, workspaceId } = deletionParamsSchema.parse(request.params);
      return context.workspaceDeletionService.execute(
        workspaceId,
        requestId,
        principal.subject,
      );
    },
  );
}
