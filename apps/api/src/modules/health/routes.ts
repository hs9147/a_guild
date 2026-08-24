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
          { id: "work-registry", status: "implemented" },
          { id: "vault", status: "implemented" },
          { id: "monitoring", status: "implemented" },
          { id: "case-management", status: "implemented" },
          { id: "licensing", status: "implemented" },
          { id: "documents", status: "implemented" },
          { id: "notifications", status: "implemented" },
          { id: "subscription", status: "implemented" },
          { id: "audit", status: "implemented" },
          { id: "subject-activity-disclosure", status: "implemented" },
        ],
        directoryProfileBoundary: {
          directoryIndexFields: ["name", "orgRef", "profileRef"],
          profileBodyOwner: "artist-guild",
          profileReferenceMode: "opaque-reference",
        },
      };
    },
  );
}
