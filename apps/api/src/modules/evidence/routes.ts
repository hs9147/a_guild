import { Readable } from "node:stream";

import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidenceManifestVerificationKeyResponse,
  EvidencePackageResponse,
  ListEvidencePackagesResponse,
  VerifyEvidenceManifestResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const packageParamsSchema = z.object({
  packageId: z.string().min(1).max(200),
});
const verificationKeyParamsSchema = z.object({
  keyId: z.string().min(1).max(200),
});
const manifestIntegritySchema = z.discriminatedUnion("algorithm", [
  z.object({
    algorithm: z.literal("ed25519"),
    keyId: z.string().min(1).max(200),
    manifestSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/u),
  }),
  z.object({
    algorithm: z.literal("ed25519-sha256"),
    keyId: z.string().min(1).max(200),
    manifestSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/u),
  }),
  z.object({
    algorithm: z.literal("hmac-sha256"),
    keyId: z.string().min(1).max(200),
    manifestSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    signature: z.string().regex(/^[a-f0-9]{64}$/u),
  }),
]);
const verifyManifestSchema = z.object({
  integrity: manifestIntegritySchema,
  manifest: z
    .object({
      generatedAt: z.string().min(1).max(100),
      generatedBySubject: z.string().min(1).max(500),
      packageId: z.string().min(1).max(200),
      schemaVersion: z.literal(1),
      workspaceId: z.string().min(1).max(200),
    })
    .passthrough(),
});

export function registerEvidenceRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get<{ Params: { keyId: string } }>(
    "/v1/evidence-manifest-verification-keys/:keyId",
    async (request, reply): Promise<EvidenceManifestVerificationKeyResponse> => {
      const { keyId } = verificationKeyParamsSchema.parse(request.params);
      const key = context.evidencePackageService.verificationKey(keyId);
      reply.header("cache-control", "public, max-age=3600, immutable");
      return key;
    },
  );

  app.post(
    "/v1/evidence-manifests/verify",
    async (request, reply): Promise<VerifyEvidenceManifestResponse> => {
      const input = verifyManifestSchema.parse(request.body);
      reply.header("cache-control", "no-store");
      return context.evidencePackageService.verifyManifest(
        input.manifest as unknown as EvidenceManifest,
        input.integrity as EvidenceManifestIntegrity,
      );
    },
  );

  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/evidence-packages",
    async (request): Promise<ListEvidencePackagesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const items = await context.evidencePackageService.list(
        workspaceId,
        caseId,
      );

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `evidence-packages:${workspaceId}:${caseId}`,
      );
    },
  );

  app.post<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/evidence-packages",
    async (request, reply): Promise<EvidencePackageResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const evidencePackage =
        await context.evidencePackageService.createForCase(
          workspaceId,
          caseId,
          subject,
        );

      return reply.code(201).send(evidencePackage);
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/document.pdf",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const bytes = await context.evidencePackageService.renderPdf(
        workspaceId,
        packageId,
        subject,
      );

      return attachment(
        reply,
        `evidence-${packageId}.pdf`,
        "application/pdf",
        evidencePackage.integrity.manifestSha256,
      ).send(Buffer.from(bytes));
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/manifest.json",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const body = await context.evidencePackageService.exportJson(
        workspaceId,
        packageId,
        subject,
      );

      return attachment(
        reply,
        `evidence-${packageId}.json`,
        "application/json; charset=utf-8",
        evidencePackage.integrity.manifestSha256,
      ).send(body);
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/manifest.csv",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const body = await context.evidencePackageService.exportCsv(
        workspaceId,
        packageId,
        subject,
      );

      return attachment(
        reply,
        `evidence-${packageId}.csv`,
        "text/csv; charset=utf-8",
        evidencePackage.integrity.manifestSha256,
      ).send(`\uFEFF${body}`);
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId/archive.zip",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      const evidencePackage = await context.evidencePackageService.get(
        workspaceId,
        packageId,
      );
      const body = await context.evidencePackageService.exportArchive(
        workspaceId,
        packageId,
        subject,
      );
      return reply
        .header("cache-control", "private, no-store")
        .header(
          "content-disposition",
          `attachment; filename="evidence-${packageId}-with-originals.zip"`,
        )
        .header("content-type", "application/zip")
        .header("x-content-type-options", "nosniff")
        .header(
          "x-manifest-sha256",
          evidencePackage.integrity.manifestSha256,
        )
        .send(Readable.from(body));
    },
  );

  app.get<{ Params: { packageId: string } }>(
    "/v1/evidence-packages/:packageId",
    async (request): Promise<EvidencePackageResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { packageId } = packageParamsSchema.parse(request.params);
      return context.evidencePackageService.get(workspaceId, packageId);
    },
  );
}

function attachment(
  reply: FastifyReply,
  fileName: string,
  contentType: string,
  etag: string,
): FastifyReply {
  return reply
    .header("cache-control", "private, no-store")
    .header("content-disposition", `attachment; filename="${fileName}"`)
    .header("content-type", contentType)
    .header("etag", `"${etag}"`)
    .header("x-content-type-options", "nosniff");
}
