import type {
  CreateVaultUploadRequest,
  CreateVaultUploadResponse,
  ListVaultFilesResponse,
  VaultFileResponse,
  RequestVaultProcessingResponse,
  UpdateVaultFileVisibilityRequest,
  VaultDownloadTargetResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";
import { HttpRequestError } from "../../http-errors.js";

const createUploadSchema = z.object({
  clientSha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  contentType: z.string().min(1).max(255),
  fileKind: z.literal("source"),
  fileName: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive(),
  visibility: z.enum(["private", "monitoring", "public"]).optional(),
});
const updateVisibilitySchema = z.object({
  visibility: z.enum(["private", "monitoring", "public"]),
});
const workParamsSchema = z.object({
  workId: z.string().min(1).max(200),
});
const fileParamsSchema = z.object({
  fileId: z.string().min(1).max(200),
});
const vaultVersionCursorSchema = z.coerce.number().int().positive().safe();

export function registerVaultRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  if (!app.hasContentTypeParser("application/octet-stream")) {
    app.addContentTypeParser(
      "application/octet-stream",
      { parseAs: "buffer" },
      (_request, body, done) => done(null, body),
    );
  }

  app.post<{
    Body: CreateVaultUploadRequest;
    Params: { workId: string };
  }>(
    "/v1/works/:workId/uploads",
    async (request, reply): Promise<CreateVaultUploadResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { workId } = workParamsSchema.parse(request.params);
      const input = createUploadSchema.parse(request.body);
      const upload = await context.vaultService.createUpload({
        clientSha256: input.clientSha256,
        contentType: input.contentType,
        createdBySubject: subject,
        fileKind: input.fileKind,
        fileName: input.fileName,
        sizeBytes: input.sizeBytes,
        ...(input.visibility ? { visibility: input.visibility } : {}),
        workId,
        workspaceId,
      });

      return reply.code(201).send(upload);
    },
  );

  app.patch<{
    Body: UpdateVaultFileVisibilityRequest;
    Params: { fileId: string };
  }>(
    "/v1/vault/files/:fileId/visibility",
    async (request): Promise<VaultFileResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { fileId } = fileParamsSchema.parse(request.params);
      const { visibility } = updateVisibilitySchema.parse(request.body);
      return context.vaultService.changeVisibility(
        workspaceId,
        fileId,
        visibility,
        subject,
      );
    },
  );

  app.get<{ Params: { fileId: string; workspaceId: string } }>(
    "/v1/public/vault-files/:workspaceId/:fileId/derivative",
    async (request, reply): Promise<VaultDownloadTargetResponse> => {
      const params = z.object({
        fileId: z.string().min(1).max(200),
        workspaceId: z.string().min(1).max(200),
      }).parse(request.params);
      reply.header("cache-control", "no-store");
      return context.vaultService.createPublicDerivativeTarget(
        params.workspaceId,
        params.fileId,
      );
    },
  );

  app.put<{
    Body: Buffer;
    Params: { fileId: string };
  }>(
    "/v1/vault/uploads/:fileId/content",
    {
      bodyLimit: context.vaultService.maxFileSizeBytes,
    },
    async (request, reply): Promise<void> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { fileId } = fileParamsSchema.parse(request.params);

      if (!Buffer.isBuffer(request.body)) {
        throw new HttpRequestError(
          400,
          "binary_body_required",
          "application/octet-stream 파일 본문이 필요합니다.",
        );
      }

      await context.vaultService.putDevelopmentObject(
        workspaceId,
        fileId,
        request.body,
      );
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { fileId: string } }>(
    "/v1/vault/uploads/:fileId/complete",
    async (request): Promise<VaultFileResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { fileId } = fileParamsSchema.parse(request.params);
      return context.vaultService.completeUpload(workspaceId, fileId);
    },
  );

  app.get<{ Params: { workId: string } }>(
    "/v1/works/:workId/files",
    async (request): Promise<ListVaultFilesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { workId } = workParamsSchema.parse(request.params);
      const scope = `vault-files:${workspaceId}:${workId}`;
      const pageQuery = context.cursorPagination.parseKeysetQuery(
        request.query,
        scope,
      );
      if (pageQuery.legacyOffset !== undefined) {
        return context.cursorPagination.page(
          await context.vaultService.listFiles(workspaceId, workId),
          pageQuery,
          scope,
        );
      }
      const items = await context.vaultService.listFilesPage({
        ...(pageQuery.after
          ? {
              after: {
                id: pageQuery.after.id,
                versionNumber: vaultVersionCursorSchema.parse(
                  pageQuery.after.sortValue,
                ),
              },
            }
          : {}),
        limit: pageQuery.limit + 1,
        workspaceId,
        workId,
      });
      return context.cursorPagination.keysetPage(
        items,
        pageQuery,
        scope,
        (item) => ({
          id: item.id,
          sortValue: String(item.versionNumber),
        }),
      );
    },
  );

  app.post<{ Params: { fileId: string } }>(
    "/v1/vault/files/:fileId/reprocess",
    async (request, reply): Promise<RequestVaultProcessingResponse> => {
      const { workspaceId } = await context.workspaceAccess.requireWorkspacePermission(request, "write");
      const { fileId } = fileParamsSchema.parse(request.params);
      const idempotencyKey = request.headers["idempotency-key"];
      if (typeof idempotencyKey !== "string") {
        throw new HttpRequestError(400, "idempotency_key_required", "Idempotency-Key 헤더가 필요합니다.");
      }
      return reply.code(202).send(await context.vaultProcessingRequestService.request(workspaceId, fileId, idempotencyKey));
    },
  );
}
