import type {
  CaseEvidenceAttachmentResponse,
  CreateCaseEvidenceAttachmentRequest,
  CreateCaseEvidenceAttachmentResponse,
  ListCaseEvidenceAttachmentsResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";
import { HttpRequestError } from "../../http-errors.js";

const caseParamsSchema = z.object({
  caseId: z.string().min(1).max(200),
});
const attachmentParamsSchema = z.object({
  attachmentId: z.string().min(1).max(200),
});
const createAttachmentSchema = z.object({
  clientSha256: z.string().regex(/^[a-fA-F0-9]{64}$/u),
  contentType: z.string().min(1).max(255),
  fileName: z.string().min(1).max(255),
  note: z.string().max(2_000).optional(),
  sizeBytes: z.number().int().positive(),
});

export function registerCaseEvidenceRoutes(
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
    Body: CreateCaseEvidenceAttachmentRequest;
    Params: { caseId: string };
  }>(
    "/v1/cases/:caseId/evidence-attachments",
    async (request, reply): Promise<CreateCaseEvidenceAttachmentResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const input = createAttachmentSchema.parse(request.body);
      const upload =
        await context.caseEvidenceAttachmentService.createUpload(
          workspaceId,
          caseId,
          subject,
          {
            clientSha256: input.clientSha256,
            contentType: input.contentType,
            fileName: input.fileName,
            ...(input.note ? { note: input.note } : {}),
            sizeBytes: input.sizeBytes,
          },
        );
      return reply.code(201).send(upload);
    },
  );

  app.get<{ Params: { caseId: string } }>(
    "/v1/cases/:caseId/evidence-attachments",
    async (request): Promise<ListCaseEvidenceAttachmentsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { caseId } = caseParamsSchema.parse(request.params);
      const items = await context.caseEvidenceAttachmentService.list(
        workspaceId,
        caseId,
      );
      return { items, nextCursor: null };
    },
  );

  app.put<{
    Body: Buffer;
    Params: { attachmentId: string };
  }>(
    "/v1/case-evidence/uploads/:attachmentId/content",
    {
      bodyLimit:
        context.caseEvidenceAttachmentService.maxFileSizeBytes,
    },
    async (request, reply): Promise<void> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { attachmentId } = attachmentParamsSchema.parse(
        request.params,
      );
      if (!Buffer.isBuffer(request.body)) {
        throw new HttpRequestError(
          400,
          "binary_body_required",
          "application/octet-stream 파일 본문이 필요합니다.",
        );
      }
      await context.caseEvidenceAttachmentService.putDevelopmentObject(
        workspaceId,
        attachmentId,
        request.body,
      );
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { attachmentId: string } }>(
    "/v1/case-evidence/uploads/:attachmentId/complete",
    async (request): Promise<CaseEvidenceAttachmentResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { attachmentId } = attachmentParamsSchema.parse(
        request.params,
      );
      return context.caseEvidenceAttachmentService.completeUpload(
        workspaceId,
        attachmentId,
      );
    },
  );
}
