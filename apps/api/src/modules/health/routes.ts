import type {
  CapabilitiesResponse,
  HealthResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get("/health", async (): Promise<HealthResponse> => {
    return {
      service: "artist-guild-api",
      status: "ok",
      timestamp: new Date().toISOString(),
      version: process.env.APP_VERSION ?? "0.1.0",
    };
  });

  app.get(
    "/v1/system/capabilities",
    async (): Promise<CapabilitiesResponse> => {
      return {
        architecture: "modular-monolith",
        capabilities: [
          { id: "identity", status: "implemented" },
          { id: "work-registry", status: "skeleton" },
          { id: "vault", status: "skeleton" },
          { id: "monitoring", status: "skeleton" },
          { id: "case-management", status: "skeleton" },
          { id: "licensing", status: "skeleton" },
          { id: "documents", status: "skeleton" },
          { id: "notifications", status: "implemented" },
          { id: "subscription", status: "planned" },
          { id: "audit", status: "planned" },
        ],
      };
    },
  );
}
