import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "@artist-guild/domain";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";

import { createAppContext, type AppContext } from "./app-context.js";
import { registerCaseRoutes } from "./modules/cases/routes.js";
import { registerHealthRoutes } from "./modules/health/routes.js";
import { registerMonitoringRoutes } from "./modules/monitoring/routes.js";
import {
  HttpRequestError,
  registerWorkRoutes,
  toApiError,
} from "./modules/works/routes.js";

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
  registerWorkRoutes(app, context);
  registerMonitoringRoutes(app, context);
  registerCaseRoutes(app, context);

  app.setNotFoundHandler((request, reply) => {
    return reply.code(404).send({
      code: "route_not_found",
      message: "요청한 API 경로를 찾을 수 없습니다.",
      requestId: request.id,
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpRequestError) {
      return reply
        .code(error.statusCode)
        .send(toApiError(error, request.id));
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
