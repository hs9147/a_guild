import { Readable } from "node:stream";

import type {
  CaseCaptureArtifactKind,
  CaseCaptureResponse,
  CreateCaseCaptureArtifactDownloadResponse,
  CreateCaseCaptureDownloadResponse,
  ListCaseCapturesResponse,
  RequestAuthenticatedCaseCaptureRequest,
  RequestCaseCaptureRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const captureParamsSchema = z.object({
  captureId: z.string().min(1).max(200),
});
const captureArtifactParamsSchema = captureParamsSchema.extend({
  artifactKind: z.enum([
    "dom",
    "pdf",
    "response_headers",
    "screenshot",
    "snapshot",
  ]),
});
const downloadQuerySchema = z.object({
  token: z.string().min(1).max(500),
});
const requestCaptureSchema = z
  .object({
    captureType: z
      .enum(["http_snapshot", "browser_screenshot"])
      .optional(),
    sourceUrl: z.string().url().max(4_096).optional(),
  })
  .default({});
const requestAuthenticatedCaptureSchema = z.object({
  approvalExpiresAt: z.string().datetime({ offset: true }),
  approvalReason: z.string().trim().min(10).max(1_000),
  riskAcknowledged: z.literal(true),
  sessionSecretReference: z.string().trim().min(1).max(500),
  sourceUrl: z.string().url().max(4_096),
});

export function registerCaptureRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/captures",
    async (request): Promise<ListCaseCapturesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const items = await context.caseCaptureService.list(
        workspaceId,
        caseId,
      );
      const pageQuery = context.cursorPagination.parseQuery(request.query);
      return context.cursorPagination.page(
        items,
        pageQuery,
        `case-captures:${workspaceId}:${caseId}`,
      );
    },
  );

  app.post<{
    Body: RequestCaseCaptureRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/captures",
    async (request, reply): Promise<CaseCaptureResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = requestCaptureSchema.parse(request.body);
      const capture = await context.caseCaptureService.request(
        workspaceId,
        caseId,
        subject,
        input.sourceUrl,
        input.captureType,
      );
      return reply.code(202).send(capture);
    },
  );

  app.post<{
    Body: RequestAuthenticatedCaseCaptureRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/live-captures",
    async (request, reply): Promise<CaseCaptureResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_audit",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = requestAuthenticatedCaptureSchema.parse(request.body);
      const capture = await context.caseCaptureService.requestAuthenticated(
        workspaceId,
        caseId,
        subject,
        input,
      );
      return reply.code(202).send(capture);
    },
  );

  app.post<{ Params: { captureId: string } }>(
    "/v1/case-captures/:captureId/download",
    async (request): Promise<CreateCaseCaptureDownloadResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { captureId } = captureParamsSchema.parse(request.params);
      return context.caseCaptureService.createDownload(
        workspaceId,
        captureId,
        subject,
      );
    },
  );

  app.post<{
    Params: { artifactKind: CaseCaptureArtifactKind; captureId: string };
  }>(
    "/v1/case-captures/:captureId/artifacts/:artifactKind/download",
    async (request): Promise<CreateCaseCaptureArtifactDownloadResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { artifactKind, captureId } =
        captureArtifactParamsSchema.parse(request.params);
      return context.caseCaptureService.createArtifactDownload(
        workspaceId,
        captureId,
        artifactKind,
        subject,
      );
    },
  );

  app.get<{
    Params: { captureId: string };
    Querystring: { token: string };
  }>(
    "/v1/case-captures/:captureId/content",
    async (request, reply) => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { captureId } = captureParamsSchema.parse(request.params);
      const { token } = downloadQuerySchema.parse(request.query);
      const download = await context.caseCaptureService.openDownload(
        workspaceId,
        captureId,
        token,
      );
      const extension =
        download.capture.captureType === "browser_screenshot" ||
        download.capture.captureType === "authenticated_browser_screenshot"
          ? "png"
          : "snapshot";
      return reply
        .header("cache-control", "private, no-store")
        .header(
          "content-disposition",
          `attachment; filename="case-capture-${safeFilePart(captureId)}.${extension}"`,
        )
        .header("content-type", download.capture.contentType!)
        .header("x-content-sha256", download.capture.sha256!)
        .header("x-content-type-options", "nosniff")
        .send(Readable.from(download.body));
    },
  );

  app.get<{
    Params: { artifactKind: CaseCaptureArtifactKind; captureId: string };
    Querystring: { token: string };
  }>(
    "/v1/case-captures/:captureId/artifacts/:artifactKind/content",
    async (request, reply) => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { artifactKind, captureId } =
        captureArtifactParamsSchema.parse(request.params);
      const { token } = downloadQuerySchema.parse(request.query);
      const download = await context.caseCaptureService.openArtifactDownload(
        workspaceId,
        captureId,
        artifactKind,
        token,
      );
      return reply
        .header("cache-control", "private, no-store")
        .header(
          "content-disposition",
          `attachment; filename="case-capture-${safeFilePart(captureId)}-${artifactKind}.${artifactExtension(artifactKind)}"`,
        )
        .header("content-type", download.artifact.contentType)
        .header("x-content-sha256", download.artifact.sha256)
        .header("x-content-type-options", "nosniff")
        .send(Readable.from(download.body));
    },
  );
}

function safeFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/gu, "_").slice(0, 180) || "capture";
}

function artifactExtension(kind: CaseCaptureArtifactKind): string {
  return {
    dom: "html",
    pdf: "pdf",
    response_headers: "headers.json",
    screenshot: "png",
    snapshot: "snapshot",
  }[kind];
}
