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

/**
 * 개발 헤더가 열리는 환경. **목록에 있는 것만 열린다** — 새 환경 이름이 생겨도
 * 조용히 열리지 않는다.
 */
/**
 * 개발 헤더가 열리는 자리 — **적어야 열린다.**
 *
 * 종전에는 `undefined`가 이 목록에 있었다. 「말하지 않았으면 개발이겠지」인데
 * **`NODE_ENV`를 안 주는 실행은 개발만이 아니다** — `node dist/main.js` 한 줄이
 * 그렇고, 그 한 줄이 운영 DB를 볼 수도 있다. 그때 `x-development-subject`
 * 한 줄이면 남의 작업공간을 읽고 쓴다.
 *
 * **말하지 않은 것을 열림으로 읽지 않는다.** `dev` 스크립트가 스스로
 * `NODE_ENV=development`를 말하고(`package.json`), vitest는 `test`를 넣는다 —
 * 두 자리 다 적고 있으므로 이 목록에서 «침묵»을 뺄 수 있다.
 */
const DEVELOPMENT_HEADERS_ALLOWED = ["development", "test"].includes(
  process.env.NODE_ENV ?? "",
);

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
      // **개발 헤더는 신원을 통째로 사칭한다.** 발급자가 없는 배포에서 이 자리가
      // 열려 있으면 `x-development-subject: 아무개` 한 줄로 남의 작업공간을
      // 읽고 쓴다 — 길드는 증거·라이선스·금고를 들고 있다.
      //
      // 종전에는 `NODE_ENV === "production"`이 아니면 언제나 열려 있었는데,
      // **운영이 아닌 실배포가 생겼다** — A2A 표면만 내는 배포는 S3 버킷을
      // 요구하는 `production` 관문을 통과할 수 없어 `staging`으로 선다.
      // 그래서 «운영이 아니다»가 «열어도 된다»를 뜻하지 않게 뒤집는다:
      // **개발과 시험에서만 열린다.**
      if (!DEVELOPMENT_HEADERS_ALLOWED) {
        throw new HttpRequestError(
          401,
          "unauthorized",
          "인증이 구성되지 않았습니다.",
        );
      }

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
