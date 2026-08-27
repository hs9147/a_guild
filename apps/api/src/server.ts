import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
  LicenseSignatureArtifactStoreError,
  LicenseSignatureProviderError,
} from "@artist-guild/domain";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";

import { createAppContext, type AppContext } from "./app-context.js";
import { HttpRequestError, toApiError } from "./http-errors.js";
import { registerCaseRoutes } from "./modules/cases/routes.js";
import { registerAuditRoutes } from "./modules/audit/routes.js";
import { registerA2aRoutes } from "./modules/a2a/routes.js";
import { registerActivityDisclosureRoutes } from "./modules/activity-disclosures/routes.js";
import { registerCaptureRoutes } from "./modules/captures/routes.js";
import { registerCaseEvidenceRoutes } from "./modules/case-evidence/routes.js";
import { registerCaseResponseRoutes } from "./modules/case-responses/routes.js";
import { registerEvidenceRoutes } from "./modules/evidence/routes.js";
import { registerHealthRoutes } from "./modules/health/routes.js";
import { registerIdentityRoutes } from "./modules/identity/routes.js";
import { registerLicenseRoutes } from "./modules/licenses/routes.js";
import { registerMonitoringRoutes } from "./modules/monitoring/routes.js";
import { registerNotificationRoutes } from "./modules/notifications/routes.js";
import { registerOperationsRoutes } from "./modules/operations/routes.js";
import { registerVaultRoutes } from "./modules/vault/routes.js";
import { registerSubscriptionRoutes } from "./modules/subscriptions/routes.js";
import { registerWorkRoutes } from "./modules/works/routes.js";

export interface ServerOptions {
  context?: AppContext;
  logger?: boolean;
}

export function createServer(options: ServerOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    requestIdHeader: "x-request-id",
  });
  const context = options.context ?? createAppContext();

  registerHealthRoutes(app);
  // 발급자가 설정되지 않은 배포에서는 이 안에서 아무것도 등록하지 않는다.
  registerA2aRoutes(app, context);
  registerActivityDisclosureRoutes(app, context);
  registerAuditRoutes(app, context);
  registerIdentityRoutes(app, context);
  registerLicenseRoutes(app, context);
  registerWorkRoutes(app, context);
  registerSubscriptionRoutes(app, context);
  registerMonitoringRoutes(app, context);
  registerNotificationRoutes(app, context);
  registerOperationsRoutes(app, context);
  registerCaseRoutes(app, context);
  registerCaptureRoutes(app, context);
  registerCaseEvidenceRoutes(app, context);
  registerCaseResponseRoutes(app, context);
  registerEvidenceRoutes(app, context);
  registerVaultRoutes(app, context);

  app.setNotFoundHandler((request, reply) => {
    return reply.code(404).send({
      code: "route_not_found",
      message: "요청한 API 경로를 찾을 수 없습니다.",
      requestId: request.id,
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpRequestError) {
      if (error.statusCode === 401) {
        reply.header("www-authenticate", "Bearer");
      }

      return reply
        .code(error.statusCode)
        .send(toApiError(error, request.id));
    }

    if (error instanceof LicenseSignatureProviderError) {
      const notConfigured =
        error.code === "signature_provider_not_configured" ||
        error.code === "signature_provider_auth_unavailable";
      return reply.code(notConfigured ? 503 : 502).send({
        code: error.code,
        message: error.message,
        requestId: request.id,
      });
    }

    if (error instanceof LicenseSignatureArtifactStoreError) {
      return reply.code(503).send({
        code: error.code,
        message: error.message,
        requestId: request.id,
      });
    }

    if (error instanceof ZodError || error instanceof DomainValidationError) {
      return reply.code(400).send({
        code: "validation_failed",
        message:
          error instanceof ZodError
            ? "요청 값이 올바르지 않습니다."
            : error.message,
        requestId: request.id,
      });
    }

    if (error instanceof DomainNotFoundError) {
      return reply.code(404).send({
        code: "resource_not_found",
        message: error.message,
        requestId: request.id,
      });
    }

    if (error instanceof DomainForbiddenError) {
      return reply.code(403).send({
        code: "permission_denied",
        message: error.message,
        requestId: request.id,
      });
    }

    if (error instanceof DomainConflictError) {
      return reply.code(409).send({
        code: "invalid_state_transition",
        message: error.message,
        requestId: request.id,
      });
    }

    request.log.error({ error }, "Unhandled API error");

    return reply.code(500).send({
      code: "internal_error",
      message: "요청을 처리하지 못했습니다.",
      requestId: request.id,
    });
  });

  return app;
}
