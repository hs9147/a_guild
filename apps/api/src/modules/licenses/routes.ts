import type {
  ChangeLicenseStatusRequest,
  CreateLicenseRequest,
  CreateLicenseRenewalRequest,
  CreateLicenseTemplateRequest,
  LicenseResponse,
  LicenseDocumentResponse,
  LicenseTemplateResponse,
  ListLicenseDocumentsResponse,
  ListLicenseRenewalsResponse,
  ListLicensesResponse,
  ListLicenseTemplatesResponse,
  ReclassifyLicenseDetectionsResponse,
  UpdateLicenseTemplateRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";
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
      return {
        items: await context.licenseTemplateService.list(workspaceId),
        nextCursor: null,
      };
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

      return { items, nextCursor: null };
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
      return {
        items: await context.licenseService.listRenewalChain(
          workspaceId,
          licenseId,
        ),
        nextCursor: null,
      };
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
      return { items, nextCursor: null };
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
