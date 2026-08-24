import type {
  CaseCaptureOperationsStatusResponse,
  CryptographicOperationsStatusResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../../app-context.js";
import { requireWorkspaceId } from "../../auth/workspace-access.js";
import { renderCryptographicPrometheusMetrics } from "./cryptographic-prometheus.js";

export function registerOperationsRoutes(app: FastifyInstance, context: AppContext): void {
  app.get("/v1/operations/events/status", async (request, reply) => {
    const principal = await context.workspaceAccess.authenticate(request);
    const workspaceId = requireWorkspaceId(request);
    const status = await context.eventOperationsService.status({ subject: principal.subject, workspaceId });
    return reply.header("cache-control", "no-store").send(status);
  });
  app.get("/v1/operations/captures/status", async (request, reply): Promise<CaseCaptureOperationsStatusResponse> => {
    const principal = await context.workspaceAccess.authenticate(request);
    const workspaceId = requireWorkspaceId(request);
    const status = await context.caseCaptureOperationsService.status({
      subject: principal.subject,
      workspaceId,
    });
    return reply.header("cache-control", "no-store").send(status);
  });
  app.get(
    "/v1/operations/cryptography/status",
    async (request, reply): Promise<CryptographicOperationsStatusResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const workspaceId = requireWorkspaceId(request);
      const status = await context.cryptographicOperationsService.status({
        subject: principal.subject,
        workspaceId,
      });
      return reply.header("cache-control", "no-store").send(status);
    },
  );
  app.get(
    "/v1/operations/cryptography/metrics",
    async (request, reply) => {
      const principal = await context.workspaceAccess.authenticate(request);
      const workspaceId = requireWorkspaceId(request);
      const status = await context.cryptographicOperationsService.status({
        subject: principal.subject,
        workspaceId,
      });
      return reply
        .header("cache-control", "no-store")
        .type("text/plain; version=0.0.4; charset=utf-8")
        .send(renderCryptographicPrometheusMetrics(status));
    },
  );
}
