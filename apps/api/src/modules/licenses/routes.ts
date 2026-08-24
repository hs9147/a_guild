import type {
  AcceptLicenseRequest,
  ChangeLicenseStatusRequest,
  CreateLicenseAcceptanceSessionRequest,
  CreateLicenseAcceptanceSessionResponse,
  CreateLicenseRequest,
  CreateLicenseRenewalRequest,
  CreateLicenseTemplateRequest,
  LicenseResponse,
  LicenseDocumentResponse,
  LicenseSignatureEnvelopeResponse,
  LicenseSignatureWebhookRequest,
  LicenseSignatureWebhookResponse,
  LicenseAcceptanceSessionResponse,
  LicenseTemplateResponse,
  ListLicenseDocumentsResponse,
  ListLicenseSignatureEnvelopesResponse,
  ListLicenseAcceptanceSessionsResponse,
  ListLicenseRenewalsResponse,
  ListLicensesResponse,
  ListLicenseTemplatesResponse,
  ReclassifyLicenseDetectionsResponse,
  PublicLicenseAcceptanceViewResponse,
  UpdateLicenseTemplateRequest,
} from "@artist-guild/contracts";
import { DomainForbiddenError } from "@artist-guild/domain";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { FastifyRequest } from "fastify";
import { Readable } from "node:stream";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const domainRuleSchema = z.object({
  domain: z.string().min(1).max(253),
  includeSubdomains: z.boolean(),
});
const termsSchema = z.object({
  allowAiTraining: z.boolean(),
  allowMerchandise: z.boolean(),
  allowModification: z.boolean(),
  allowRedistribution: z.boolean(),
  allowSublicensing: z.boolean(),
  amountMicros: z.string().regex(/^\d+$/u).max(100),
  creditRequired: z.boolean(),
  creditText: z.string().max(2_000).optional(),
  currency: z.string().length(3),
  exclusive: z.boolean(),
  impressionLimit: z.number().int().positive().safe().optional(),
  media: z.array(z.string().min(1).max(200)).min(1).max(100),
  paymentStatus: z.enum([
    "unpaid",
    "pending",
    "paid",
    "refunded",
    "waived",
  ]),
  quantityLimit: z.number().int().positive().safe().optional(),
  territories: z.array(z.string().min(1).max(200)).min(1).max(100),
  usageType: z.enum(["personal", "commercial", "both"]),
});
const createLicenseSchema = z
  .object({
    buyerEmail: z.string().email().max(320).optional(),
    buyerName: z.string().min(1).max(200),
    domains: z.array(domainRuleSchema).max(100).optional(),
    externalReference: z.string().min(1).max(500).optional(),
    templateId: z.string().min(1).max(200).optional(),
    terms: termsSchema.optional(),
    validFrom: z.iso.datetime({ offset: true }),
    validUntil: z.iso.datetime({ offset: true }).optional(),
    workId: z.string().min(1).max(200),
  })
  .refine((value) => Boolean(value.templateId) !== Boolean(value.terms));
const createLicenseTemplateSchema = z.object({
  defaultValidityDays: z.number().int().min(1).max(3_650),
  description: z.string().max(2_000).optional(),
  domains: z.array(domainRuleSchema).max(100).optional(),
  name: z.string().min(1).max(200),
  terms: termsSchema,
});
const updateLicenseTemplateSchema = z
  .object({
    defaultValidityDays: z.number().int().min(1).max(3_650).optional(),
    description: z.string().max(2_000).nullable().optional(),
    domains: z.array(domainRuleSchema).max(100).optional(),
    name: z.string().min(1).max(200).optional(),
    terms: termsSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
const licenseParamsSchema = z.object({
  licenseId: z.string().min(1).max(200),
});
const templateParamsSchema = z.object({
  templateId: z.string().min(1).max(200),
});
const documentParamsSchema = z.object({
  documentId: z.string().min(1).max(200),
});
const signatureEnvelopeParamsSchema = z.object({
  envelopeId: z.string().min(1).max(200),
});
const signatureArtifactParamsSchema = z.object({
  envelopeId: z.string().min(1).max(200),
  kind: z.enum([
    "source_document",
    "completed_document",
    "completion_certificate",
  ]),
});
const signatureProviderParamsSchema = z.object({
  provider: z.string().min(1).max(100),
});
const rawSignatureWebhookPayloads = new WeakMap<FastifyRequest, Uint8Array>();
const listLicensesQuerySchema = z.object({
  workId: z.string().min(1).max(200).optional(),
});
const changeLicenseStatusSchema = z.object({
  note: z.string().min(1).max(2_000).optional(),
  status: z.enum(["issued", "accepted", "revoked"]),
});
const createLicenseRenewalSchema = z
  .object({
    buyerEmail: z.string().email().max(320).nullable().optional(),
    buyerName: z.string().min(1).max(200).optional(),
    domains: z.array(domainRuleSchema).max(100).optional(),
    externalReference: z.string().min(1).max(500).nullable().optional(),
    templateId: z.string().min(1).max(200).optional(),
    terms: termsSchema.optional(),
    validFrom: z.iso.datetime({ offset: true }).optional(),
    validUntil: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(
    (value) =>
      !value.templateId ||
      (value.terms === undefined && value.domains === undefined),
  );
const createLicenseAcceptanceSessionSchema = z.object({
  expiresInSeconds: z.number().int().min(300).max(604_800).optional(),
});
const acceptLicenseSchema = z.object({
  consent: z.literal(true),
  signerEmail: z.string().email().max(320),
  signerName: z.string().min(1).max(200),
});
const acceptanceSessionParamsSchema = z.object({
  sessionId: z.string().min(1).max(200),
});
const publicAcceptanceSessionParamsSchema = z.object({
  sessionId: z.string().min(1).max(200),
  workspaceId: z.string().min(1).max(200),
});
const signatureWebhookBaseSchema = z.object({
  envelopeId: z.string().min(1).max(200),
  eventId: z.string().min(1).max(500),
  occurredAt: z.iso.datetime({ offset: true }),
  providerEnvelopeId: z.string().min(1).max(500),
  workspaceId: z.string().min(1).max(200),
});
const licenseSignatureWebhookSchema = z.discriminatedUnion("status", [
  signatureWebhookBaseSchema.extend({ status: z.literal("sent") }).strict(),
  signatureWebhookBaseSchema
    .extend({
      completedDocumentSha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/u)
        .optional(),
      completionProofId: z.string().min(1).max(500),
      signerEmail: z.string().email().max(320),
      signerName: z.string().min(1).max(200),
      status: z.literal("completed"),
    })
    .strict(),
  signatureWebhookBaseSchema
    .extend({
      declineReason: z.string().min(1).max(2_000).optional(),
      status: z.literal("declined"),
    })
    .strict(),
  signatureWebhookBaseSchema
    .extend({
      failureCode: z.string().regex(/^[a-z0-9_]{1,100}$/u),
      status: z.literal("failed"),
    })
    .strict(),
  signatureWebhookBaseSchema.extend({ status: z.literal("voided") }).strict(),
]);

export function registerLicenseRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.get(
    "/v1/license-templates",
    async (request): Promise<ListLicenseTemplatesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const items = await context.licenseTemplateService.list(workspaceId);
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `license-templates:${workspaceId}`,
      );
    },
  );

  app.post<{ Body: CreateLicenseTemplateRequest }>(
    "/v1/license-templates",
    async (request, reply): Promise<LicenseTemplateResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createLicenseTemplateSchema.parse(
        request.body,
      ) as CreateLicenseTemplateRequest;
      const template = await context.licenseTemplateService.create({
        ...input,
        createdBySubject: subject,
        workspaceId,
      });
      return reply.code(201).send(template);
    },
  );

  app.get<{ Params: { templateId: string } }>(
    "/v1/license-templates/:templateId",
    async (request): Promise<LicenseTemplateResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { templateId } = templateParamsSchema.parse(request.params);
      return context.licenseTemplateService.get(workspaceId, templateId);
    },
  );

  app.patch<{
    Body: UpdateLicenseTemplateRequest;
    Params: { templateId: string };
  }>(
    "/v1/license-templates/:templateId",
    async (request): Promise<LicenseTemplateResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { templateId } = templateParamsSchema.parse(request.params);
      const input = updateLicenseTemplateSchema.parse(
        request.body,
      ) as UpdateLicenseTemplateRequest;
      return context.licenseTemplateService.revise(
        workspaceId,
        templateId,
        input,
        subject,
      );
    },
  );

  app.get<{ Querystring: { workId?: string } }>(
    "/v1/licenses",
    async (request): Promise<ListLicensesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { workId } = listLicensesQuerySchema.parse(request.query);
      const items = await context.licenseService.list(workspaceId, workId);

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `licenses:${workspaceId}:${workId ?? "all"}`,
      );
    },
  );

  app.get<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/renewals",
    async (request): Promise<ListLicenseRenewalsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const items = await context.licenseService.listRenewalChain(
        workspaceId,
        licenseId,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `license-renewals:${workspaceId}:${licenseId}`,
      );
    },
  );

  app.get<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/acceptance-sessions",
    async (request, reply): Promise<ListLicenseAcceptanceSessionsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const items = await context.licenseAcceptanceService.list(
        workspaceId,
        licenseId,
      );
      return noStore(reply).send(
        context.cursorPagination.page(
          items,
          context.cursorPagination.parseQuery(request.query),
          `license-acceptances:${workspaceId}:${licenseId}`,
        ),
      );
    },
  );

  app.post<{
    Body: CreateLicenseAcceptanceSessionRequest;
    Params: { licenseId: string };
  }>(
    "/v1/licenses/:licenseId/acceptance-sessions",
    async (request, reply): Promise<CreateLicenseAcceptanceSessionResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const input = createLicenseAcceptanceSessionSchema.parse(
        request.body ?? {},
      ) as CreateLicenseAcceptanceSessionRequest;
      const session = await context.licenseAcceptanceService.create(
        workspaceId,
        licenseId,
        subject,
        input.expiresInSeconds,
      );
      return noStore(reply).code(201).send(session);
    },
  );

  app.get<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/signature-envelopes",
    async (request, reply): Promise<ListLicenseSignatureEnvelopesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const items = await context.licenseSignatureEnvelopeService.list(
        workspaceId,
        licenseId,
      );
      return noStore(reply).send(
        context.cursorPagination.page(
          items,
          context.cursorPagination.parseQuery(request.query),
          `license-signatures:${workspaceId}:${licenseId}`,
        ),
      );
    },
  );

  app.post<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/signature-envelopes",
    async (request, reply): Promise<LicenseSignatureEnvelopeResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const envelope = await context.licenseSignatureEnvelopeService.create(
        workspaceId,
        licenseId,
        subject,
      );
      return noStore(reply).code(201).send(envelope);
    },
  );

  app.get<{ Params: { envelopeId: string } }>(
    "/v1/license-signature-envelopes/:envelopeId",
    async (request, reply): Promise<LicenseSignatureEnvelopeResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { envelopeId } = signatureEnvelopeParamsSchema.parse(
        request.params,
      );
      const envelope = await context.licenseSignatureEnvelopeService.get(
        workspaceId,
        envelopeId,
      );
      return noStore(reply).send(envelope);
    },
  );

  app.get<{
    Params: {
      envelopeId: string;
      kind: "completed_document" | "completion_certificate" | "source_document";
    };
  }>(
    "/v1/license-signature-envelopes/:envelopeId/artifacts/:kind",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { envelopeId, kind } = signatureArtifactParamsSchema.parse(
        request.params,
      );
      const artifact =
        await context.licenseSignatureEnvelopeService.downloadArtifact(
          workspaceId,
          envelopeId,
          kind,
          subject,
        );
      return reply
        .header("cache-control", "private, no-store")
        .header(
          "content-disposition",
          `attachment; filename="${artifact.fileName}"`,
        )
        .header("content-length", String(artifact.sizeBytes))
        .header("content-type", artifact.contentType)
        .header("x-content-sha256", artifact.sha256)
        .header("x-content-type-options", "nosniff")
        .send(Buffer.from(artifact.bytes));
    },
  );

  app.post<{
    Body: LicenseSignatureWebhookRequest;
    Params: { provider: string };
  }>(
    "/v1/webhooks/license-signatures/:provider",
    {
      preParsing: async (request, _reply, payload) => {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of payload) {
          const bytes = Buffer.from(chunk);
          total += bytes.byteLength;
          if (total > 1024 * 1024) {
            throw new Error("전자서명 webhook 원문 크기 제한을 초과했습니다.");
          }
          chunks.push(bytes);
        }
        const rawPayload = Buffer.concat(chunks);
        rawSignatureWebhookPayloads.set(request, rawPayload);
        return Readable.from(rawPayload);
      },
    },
    async (request, reply): Promise<LicenseSignatureWebhookResponse> => {
      const { provider } = signatureProviderParamsSchema.parse(request.params);
      const rawPayload = rawSignatureWebhookPayloads.get(request);
      const verification =
        await context.licenseSignatureWebhookVerifier.verify({
          ...(singleHeader(request.headers["x-authorization-digest"])
            ? {
                algorithm: singleHeader(
                  request.headers["x-authorization-digest"],
                )!,
              }
            : {}),
          payload: request.body,
          provider,
          ...(rawPayload ? { rawPayload } : {}),
          signature:
            docuSignSignatureHeaders(request.headers) ??
            singleHeader(request.headers["x-license-signature-sha256"]),
          timestamp: singleHeader(
            request.headers["x-license-signature-timestamp"],
          ),
        });
      const payload = licenseSignatureWebhookSchema.parse(
        verification.normalizedPayload ?? request.body,
      ) as LicenseSignatureWebhookRequest;
      const result = await context.licenseSignatureEnvelopeService.processWebhook(
        {
          ...payload,
          payloadSha256: verification.payloadSha256,
          provider,
        },
      );
      return noStore(reply).send(result);
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/v1/license-acceptance-sessions/:sessionId/cancel",
    async (request, reply): Promise<LicenseAcceptanceSessionResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { sessionId } = acceptanceSessionParamsSchema.parse(
        request.params,
      );
      const session = await context.licenseAcceptanceService.cancel(
        workspaceId,
        sessionId,
      );
      return noStore(reply).send(session);
    },
  );

  app.get<{
    Params: { sessionId: string; workspaceId: string };
  }>(
    "/v1/public/license-acceptance-sessions/:workspaceId/:sessionId",
    async (request, reply): Promise<PublicLicenseAcceptanceViewResponse> => {
      noStore(reply);
      const { sessionId, workspaceId } =
        publicAcceptanceSessionParamsSchema.parse(request.params);
      const session = await context.licenseAcceptanceService.viewPublic(
        workspaceId,
        sessionId,
        acceptanceBearerToken(request.headers.authorization),
      );
      return noStore(reply).send(session);
    },
  );

  app.post<{
    Body: AcceptLicenseRequest;
    Params: { sessionId: string; workspaceId: string };
  }>(
    "/v1/public/license-acceptance-sessions/:workspaceId/:sessionId/accept",
    async (request, reply): Promise<PublicLicenseAcceptanceViewResponse> => {
      noStore(reply);
      const { sessionId, workspaceId } =
        publicAcceptanceSessionParamsSchema.parse(request.params);
      const input = acceptLicenseSchema.parse(
        request.body,
      ) as AcceptLicenseRequest;
      const session = await context.licenseAcceptanceService.acceptPublic({
        ...input,
        accessToken: acceptanceBearerToken(request.headers.authorization),
        clientIp: request.ip,
        sessionId,
        userAgent: request.headers["user-agent"] ?? "unknown",
        workspaceId,
      });
      return noStore(reply).send(session);
    },
  );

  app.post<{
    Body: CreateLicenseRenewalRequest;
    Params: { licenseId: string };
  }>(
    "/v1/licenses/:licenseId/renewals",
    async (request, reply): Promise<LicenseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const input = createLicenseRenewalSchema.parse(
        request.body,
      ) as CreateLicenseRenewalRequest;
      const renewal = await context.licenseService.renew({
        ...input,
        createdBySubject: subject,
        licenseId,
        workspaceId,
      });
      return reply.code(201).send(renewal);
    },
  );

  app.post<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/reclassify",
    async (request): Promise<ReclassifyLicenseDetectionsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      return context.licenseDetectionReclassificationService.reclassify(
        workspaceId,
        licenseId,
      );
    },
  );

  app.get<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId",
    async (request): Promise<LicenseResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);

      return context.licenseService.get(workspaceId, licenseId);
    },
  );

  app.post<{ Body: CreateLicenseRequest }>(
    "/v1/licenses",
    async (request, reply): Promise<LicenseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createLicenseSchema.parse(
        request.body,
      ) as CreateLicenseRequest;
      const license = await context.licenseService.create({
        ...input,
        createdBySubject: subject,
        workspaceId,
      });

      return reply.code(201).send(license);
    },
  );

  app.patch<{
    Body: ChangeLicenseStatusRequest;
    Params: { licenseId: string };
  }>(
    "/v1/licenses/:licenseId/status",
    async (request): Promise<LicenseResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const input = changeLicenseStatusSchema.parse(
        request.body,
      ) as ChangeLicenseStatusRequest;

      return context.licenseService.changeStatus(
        workspaceId,
        licenseId,
        input,
        subject,
      );
    },
  );

  app.get<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/documents",
    async (request): Promise<ListLicenseDocumentsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const items = await context.licenseDocumentService.list(
        workspaceId,
        licenseId,
      );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `license-documents:${workspaceId}:${licenseId}`,
      );
    },
  );

  app.post<{ Params: { licenseId: string } }>(
    "/v1/licenses/:licenseId/documents",
    async (request, reply): Promise<LicenseDocumentResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { licenseId } = licenseParamsSchema.parse(request.params);
      const document = await context.licenseDocumentService.create(
        workspaceId,
        licenseId,
        subject,
      );
      return reply.code(201).send(document);
    },
  );

  app.get<{ Params: { documentId: string } }>(
    "/v1/license-documents/:documentId/document.pdf",
    async (request, reply) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { documentId } = documentParamsSchema.parse(request.params);
      const document = await context.licenseDocumentService.get(
        workspaceId,
        documentId,
      );
      const bytes = await context.licenseDocumentService.renderPdf(
        workspaceId,
        documentId,
        subject,
      );
      return attachment(
        reply,
        `license-${document.licenseId}-r${document.licenseRevisionNumber}.pdf`,
        document.documentSha256,
      ).send(Buffer.from(bytes));
    },
  );

  app.get<{ Params: { documentId: string } }>(
    "/v1/license-documents/:documentId",
    async (request): Promise<LicenseDocumentResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { documentId } = documentParamsSchema.parse(request.params);
      return context.licenseDocumentService.get(workspaceId, documentId);
    },
  );
}

function attachment(
  reply: FastifyReply,
  fileName: string,
  etag: string,
): FastifyReply {
  return reply
    .header("cache-control", "private, no-store")
    .header("content-disposition", `attachment; filename="${fileName}"`)
    .header("content-type", "application/pdf")
    .header("etag", `"${etag}"`)
    .header("x-content-type-options", "nosniff");
}

function noStore(reply: FastifyReply): FastifyReply {
  return reply
    .header("cache-control", "private, no-store")
    .header("x-content-type-options", "nosniff");
}

function acceptanceBearerToken(
  authorization: string | undefined,
): string {
  const match = authorization
    ? /^Bearer\s+(\S+)$/iu.exec(authorization.trim())
    : null;
  if (!match?.[1]) {
    throw new DomainForbiddenError(
      "라이선스 수락 세션 접근 토큰이 올바르지 않습니다.",
    );
  }
  return match[1];
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? undefined : value;
}

function docuSignSignatureHeaders(
  headers: FastifyRequest["headers"],
): string | undefined {
  const signatures: string[] = [];
  for (let index = 1; index <= 100; index += 1) {
    const value = headers[`x-docusign-signature-${index}`];
    if (typeof value === "string" && value.trim()) {
      signatures.push(value.trim());
    } else if (Array.isArray(value)) {
      signatures.push(...value.map((item) => item.trim()).filter(Boolean));
    }
  }
  return signatures.length > 0 ? signatures.join(",") : undefined;
}
