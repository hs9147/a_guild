import type {
  ListNotificationsResponse,
  NotificationPreferenceResponse,
  NotificationResponse,
  UpdateNotificationPreferenceRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const updatePreferenceSchema = z
  .object({
    detectionCreatedEmail: z.boolean().optional(),
    detectionCreatedInApp: z.boolean().optional(),
    email: z.string().email().max(320).nullable().optional(),
    licenseExpiryEmail: z.boolean().optional(),
    licenseExpiryInApp: z.boolean().optional(),
    licenseExpiryLeadDays: z.number().int().min(1).max(90).optional(),
  })
  .refine((input) => Object.keys(input).length > 0);
const notificationParamsSchema = z.object({
  notificationId: z.string().min(1).max(200),
});

export function registerNotificationRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/notification-preferences/me",
    async (request): Promise<NotificationPreferenceResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      return context.notificationService.getPreference(workspaceId, subject);
    },
  );

  app.put<{ Body: UpdateNotificationPreferenceRequest }>(
    "/v1/notification-preferences/me",
    async (request): Promise<NotificationPreferenceResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const input = updatePreferenceSchema.parse(
        request.body,
      ) as UpdateNotificationPreferenceRequest;
      return context.notificationService.updatePreference(
        workspaceId,
        subject,
        input,
      );
    },
  );

  app.get<{ Querystring: { cursor?: string; limit?: number | string } }>(
    "/v1/notifications",
    async (request): Promise<ListNotificationsResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const items = await context.notificationService.list(
        workspaceId,
        subject,
        100,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `notifications:${workspaceId}:${subject}`,
      );
    },
  );

  app.post<{ Params: { notificationId: string } }>(
    "/v1/notifications/:notificationId/read",
    async (request): Promise<NotificationResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { notificationId } = notificationParamsSchema.parse(
        request.params,
      );
      return context.notificationService.markRead(
        workspaceId,
        notificationId,
        subject,
      );
    },
  );
}
