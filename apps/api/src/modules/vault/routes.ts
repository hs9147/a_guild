import type {
  CreateVaultUploadRequest,
  CreateVaultUploadResponse,
  ListVaultFilesResponse,
  VaultFileResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";
import { HttpRequestError } from "../../http-errors.js";

const createUploadSchema = z.object({
  clientSha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  contentType: z.string().min(1).max(255),
  fileKind: z.enum(["source", "public"]),
  fileName: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive(),
});
const workParamsSchema = z.object({
  workId: z.string().min(1).max(200),
});
const fileParamsSchema = z.object({
  fileId: z.string().min(1).max(200),
});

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
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { workId } = workParamsSchema.parse(request.params);
      const input = createUploadSchema.parse(request.body);
      const upload = await context.vaultService.createUpload({
        clientSha256: input.clientSha256,
        contentType: input.contentType,
        fileKind: input.fileKind,
        fileName: input.fileName,
        sizeBytes: input.sizeBytes,
        workId,
        workspaceId,
      });

      return reply.code(201).send(upload);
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
      const items = await context.vaultService.listFiles(
        workspaceId,
        workId,
      );

      return { items, nextCursor: null };
    },
  );
}
