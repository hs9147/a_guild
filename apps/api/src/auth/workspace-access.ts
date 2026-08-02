import type {
  WorkspacePermission,
  WorkspaceService,
} from "@artist-guild/domain";
import type { FastifyRequest } from "fastify";

import { HttpRequestError } from "../http-errors.js";
import {
  AuthenticationError,
  type AuthenticatedPrincipal,
  type RequestAuthenticator,
} from "./oidc-authenticator.js";

export interface WorkspaceAccessGrant extends AuthenticatedPrincipal {
  workspaceId: string;
}

export class WorkspaceAccess {
  constructor(
    private readonly workspaceService: WorkspaceService,
    private readonly authenticator?: RequestAuthenticator,
  ) {}

  get authenticationEnabled(): boolean {
    return this.authenticator !== undefined;
  }

  async authenticate(
    request: FastifyRequest,
  ): Promise<AuthenticatedPrincipal> {
    if (!this.authenticator) {
      const developmentSubject =
        request.headers["x-development-subject"];

      return {
        subject:
          typeof developmentSubject === "string" &&
          developmentSubject.trim().length > 0
            ? developmentSubject.trim()
            : "development-user",
      };
    }

    try {
      return await this.authenticator.authenticate(
        request.headers.authorization,
      );
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw new HttpRequestError(
          401,
          "authentication_required",
          error.message,
        );
      }

      throw error;
    }
  }

  async requireWorkspacePermission(
    request: FastifyRequest,
    permission: WorkspacePermission,
  ): Promise<WorkspaceAccessGrant> {
    const workspaceId = requireWorkspaceId(request);
    const principal = await this.authenticate(request);

    await this.workspaceService.requireAccessible(workspaceId);

    if (this.authenticator) {
      await this.workspaceService.requirePermission(
        workspaceId,
        principal.subject,
        permission,
      );
    }

    return {
      ...principal,
      workspaceId,
    };
  }
}

export function requireWorkspaceId(request: FastifyRequest): string {
  const workspaceId = request.headers["x-workspace-id"];

  if (typeof workspaceId !== "string" || workspaceId.trim().length === 0) {
    throw new HttpRequestError(
      400,
      "workspace_header_required",
      "x-workspace-id 헤더가 필요합니다.",
    );
  }

  return workspaceId.trim();
}
