import type {
  WorkspacePermission,
  WorkspaceService,
} from "@artist-guild/domain";
import { DomainForbiddenError } from "@artist-guild/domain";
import type { AuthenticationAssuranceResponse } from "@artist-guild/contracts";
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

export interface TemporarySupportAccessAuthorizer {
  hasActiveReadAccess(workspaceId: string, subject: string): Promise<boolean>;
}

export class WorkspaceAccess {
  constructor(
    private readonly workspaceService: WorkspaceService,
    private readonly authenticator?: RequestAuthenticator,
    private readonly temporarySupportAccess?: TemporarySupportAccessAuthorizer,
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
        ...(typeof request.headers["x-development-authenticated-at"] === "string"
          ? {
              authenticatedAt:
                request.headers["x-development-authenticated-at"],
            }
          : {}),
        ...(typeof request.headers["x-development-authentication-methods"] === "string"
          ? {
              authenticationMethods: request.headers[
                "x-development-authentication-methods"
              ]
                .split(",")
                .map((value) => value.trim().toLowerCase())
                .filter(Boolean),
          }
          : {}),
        ...(typeof request.headers["x-development-email"] === "string" &&
        request.headers["x-development-email"].trim().length > 0
          ? { email: request.headers["x-development-email"].trim() }
          : {}),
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

  async authenticationAssurance(
    request: FastifyRequest,
    maximumAgeMs = 5 * 60_000,
  ): Promise<AuthenticationAssuranceResponse> {
    const principal = await this.authenticate(request);
    const methods = principal.authenticationMethods ?? [];
    const authenticatedAt = principal.authenticatedAt;
    const authenticatedTime = authenticatedAt
      ? Date.parse(authenticatedAt)
      : Number.NaN;
    const valid =
      hasStrongMethod(methods) &&
      Number.isFinite(authenticatedTime) &&
      authenticatedTime <= Date.now() + 60_000 &&
      Date.now() - authenticatedTime <= maximumAgeMs;
    return {
      ...(authenticatedAt ? { authenticatedAt } : {}),
      authenticationMethods: [...methods],
      ...(valid
        ? {
            stepUpValidUntil: new Date(
              authenticatedTime + maximumAgeMs,
            ).toISOString(),
          }
        : {}),
      subject: principal.subject,
    };
  }

  async requireRecentStepUp(
    request: FastifyRequest,
    maximumAgeMs = 5 * 60_000,
  ): Promise<AuthenticatedPrincipal> {
    const assurance = await this.authenticationAssurance(
      request,
      maximumAgeMs,
    );
    if (!assurance.stepUpValidUntil) {
      throw new HttpRequestError(
        403,
        "step_up_authentication_required",
        "최근 5분 이내의 MFA·OTP·WebAuthn 강화 인증이 필요합니다.",
      );
    }
    return {
      ...(assurance.authenticatedAt
        ? { authenticatedAt: assurance.authenticatedAt }
        : {}),
      authenticationMethods: assurance.authenticationMethods,
      subject: assurance.subject,
    };
  }

  async requireWorkspacePermission(
    request: FastifyRequest,
    permission: WorkspacePermission,
  ): Promise<WorkspaceAccessGrant> {
    const workspaceId = requireWorkspaceId(request);
    const principal = await this.authenticate(request);

    await this.workspaceService.requireAccessible(workspaceId);

    if (this.authenticator) {
      try {
        await this.workspaceService.requirePermission(
          workspaceId,
          principal.subject,
          permission,
        );
      } catch (error) {
        const grantedTemporarySupportRead =
          error instanceof DomainForbiddenError &&
          permission === "read" &&
          this.temporarySupportAccess &&
          await this.temporarySupportAccess.hasActiveReadAccess(
            workspaceId,
            principal.subject,
          );
        if (!grantedTemporarySupportRead) throw error;
      }
    }

    return {
      ...principal,
      workspaceId,
    };
  }
}

function hasStrongMethod(methods: readonly string[]): boolean {
  return methods.some((method) =>
    ["hwk", "mfa", "otp", "swk", "webauthn"].includes(
      method.toLowerCase(),
    ),
  );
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
