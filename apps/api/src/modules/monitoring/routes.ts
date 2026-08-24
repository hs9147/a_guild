import type {
  CorrectMonitoringProviderCallBillingRequest,
  CreateMonitoringProviderBillingFetchConfigurationRequest,
  CreateMonitoringAllowlistEntryRequest,
  DetectionResponse,
  ImportMonitoringProviderBillingExportRequest,
  ImportMonitoringProviderBillingExportResponse,
  ListDetectionsResponse,
  ListMonitoringAllowlistEntriesResponse,
  ListMonitoringProviderCallsResponse,
  ListMonitoringProviderBillingRecordsResponse,
  ListMonitoringProviderBillingImportsResponse,
  ListMonitoringProviderBillingImportRowsResponse,
  ListMonitoringProviderBillingFetchConfigurationsResponse,
  ListMonitoringProviderBillingFetchRunsResponse,
  ListMonitoringRunsResponse,
  MonitoringAllowlistEntryResponse,
  MonitoringRunStatus,
  MonitoringRunSummaryResponse,
  MonitoringProviderBillingFetchConfigurationResponse,
  ReclassifyMonitoringAllowlistEntryResponse,
  ReconcileMonitoringProviderCallRequest,
  RecordDetectionRequest,
  ReviewDetectionRequest,
  UpdateMonitoringAllowlistEntryRequest,
  UpdateMonitoringProviderBillingFetchConfigurationRequest,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { AppContext } from "../../app-context.js";

const recordDetectionSchema = z.object({
  detectedAt: z.iso.datetime().optional(),
  fingerprint: z.string().max(256).optional(),
  imageUrl: z.url().max(2_048).optional(),
  matchType: z.enum(["exact", "partial", "similar"]),
  provider: z.string().min(1).max(100),
  providerResultId: z.string().max(256).optional(),
  providerScore: z.number().finite().optional(),
  sourceUrl: z.url().max(2_048),
  workId: z.string().min(1).max(200),
});
const detectionParamsSchema = z.object({
  detectionId: z.string().min(1).max(200),
});
const listDetectionsSchema = z.object({
  workId: z.string().min(1).max(200).optional(),
});
const reviewDetectionSchema = z.object({
  note: z.string().max(2_000).optional(),
  status: z.enum([
    "authorized",
    "needs_review",
    "suspected_infringement",
    "excluded",
  ]),
});
const createAllowlistEntrySchema = z.object({
  domain: z.string().min(1).max(253),
  includeSubdomains: z.boolean().optional(),
  note: z.string().max(2_000).optional(),
  workId: z.string().min(1).max(200).optional(),
});
const updateAllowlistEntrySchema = z
  .object({
    domain: z.string().min(1).max(253).optional(),
    includeSubdomains: z.boolean().optional(),
    note: z.string().max(2_000).nullable().optional(),
    workId: z.string().min(1).max(200).nullable().optional(),
  })
  .refine(
    (input) =>
      input.domain !== undefined ||
      input.includeSubdomains !== undefined ||
      input.note !== undefined ||
      input.workId !== undefined,
    {
      message: "변경할 허용 목록 값을 입력해야 합니다.",
    },
  );
const allowlistEntryParamsSchema = z.object({
  entryId: z.string().min(1).max(200),
});
const listAllowlistEntriesSchema = z.object({
  workId: z.string().min(1).max(200).optional(),
});
const listMonitoringRunsSchema = z.object({
  from: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  provider: z.string().min(1).max(100).optional(),
  status: z
    .enum(["completed", "failed", "running", "skipped"])
    .optional(),
  to: z.iso.datetime().optional(),
  workId: z.string().min(1).max(200).optional(),
});
const listMonitoringProviderCallsSchema = z.object({
  from: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  monitoringRunId: z.string().min(1).max(200).optional(),
  provider: z.string().min(1).max(100).optional(),
  providerRequestId: z.string().min(1).max(500).optional(),
  status: z.enum(["failed", "started", "succeeded"]).optional(),
  to: z.iso.datetime().optional(),
  workId: z.string().min(1).max(200).optional(),
});
const monitoringProviderCallParamsSchema = z.object({
  callId: z.string().min(1).max(200),
});
const reconcileMonitoringProviderCallSchema = z.discriminatedUnion(
  "status",
  [
    z.object({
      amountMicros: z.string().regex(/^(?:0|[1-9][0-9]*)$/u).max(30),
      billableUnits: z.number().int().min(0),
      currency: z.string().regex(/^[A-Za-z]{3}$/u),
      note: z.string().max(2_000).optional(),
      providerReference: z.string().max(500).optional(),
      status: z.literal("billed"),
    }),
    z.object({
      note: z.string().max(2_000).optional(),
      providerReference: z.string().max(500).optional(),
      status: z.literal("not_billed"),
    }),
  ],
);
const correctMonitoringProviderCallBillingSchema =
  reconcileMonitoringProviderCallSchema.and(
    z.object({
      correctionReason: z.string().min(1).max(2_000),
    }),
  );
const idempotencyHeadersSchema = z.object({
  "idempotency-key": z.string().min(1).max(200),
});
const importMonitoringProviderBillingExportSchema = z.object({
  periodEndedAt: z.iso.datetime(),
  periodStartedAt: z.iso.datetime(),
  provider: z.string().min(1).max(100),
  rows: z
    .array(
      z.object({
        amountMicros: z
          .string()
          .regex(/^(?:0|[1-9][0-9]*)$/u)
          .max(30),
        billableUnits: z.number().int().min(0),
        currency: z.string().regex(/^[A-Za-z]{3}$/u),
        providerReference: z.string().min(1).max(500),
        providerRequestId: z.string().min(1).max(500).optional(),
        usageEndedAt: z.iso.datetime().optional(),
        usageStartedAt: z.iso.datetime().optional(),
      }),
    )
    .min(1)
    .max(1_000),
  sourceReference: z.string().min(1).max(500),
  sourceSha256: z.string().regex(/^[A-Fa-f0-9]{64}$/u),
});
const listMonitoringProviderBillingImportsSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  provider: z.string().min(1).max(100).optional(),
});
const monitoringProviderBillingImportParamsSchema = z.object({
  importId: z.string().min(1).max(200),
});
const createMonitoringProviderBillingFetchConfigurationSchema = z.object({
  authSecretReference: z.string().min(1).max(500).optional(),
  enabled: z.boolean().optional(),
  endpointUrl: z.url().max(2_048),
  intervalMs: z.number().int().min(60_000).max(2_678_400_000).optional(),
  lookbackMs: z.number().int().min(60_000).max(7_776_000_000).optional(),
  provider: z.string().min(1).max(100),
});
const updateMonitoringProviderBillingFetchConfigurationSchema = z
  .object({
    authSecretReference: z.string().min(1).max(500).nullable().optional(),
    enabled: z.boolean().optional(),
    endpointUrl: z.url().max(2_048).optional(),
    intervalMs: z.number().int().min(60_000).max(2_678_400_000).optional(),
    lookbackMs: z.number().int().min(60_000).max(7_776_000_000).optional(),
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: "변경할 청구 fetch 설정 값을 입력해야 합니다.",
  });
const monitoringProviderBillingFetchConfigurationParamsSchema = z.object({
  configurationId: z.string().min(1).max(200),
});
const listMonitoringProviderBillingFetchRunsSchema = z.object({
  configurationId: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const summarizeMonitoringRunsSchema = listMonitoringRunsSchema.omit({
  limit: true,
  status: true,
});

export function registerMonitoringRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.post<{
    Body: CreateMonitoringProviderBillingFetchConfigurationRequest;
  }>(
    "/v1/monitoring/billing-fetch-configurations",
    async (
      request,
      reply,
    ): Promise<MonitoringProviderBillingFetchConfigurationResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const input =
        createMonitoringProviderBillingFetchConfigurationSchema.parse(
          request.body,
        ) as CreateMonitoringProviderBillingFetchConfigurationRequest;
      const created =
        await context.monitoringProviderBillingFetchConfigurationService.create(
          workspaceId,
          subject,
          input,
        );
      reply.code(201);
      return created;
    },
  );

  app.get(
    "/v1/monitoring/billing-fetch-configurations",
    async (
      request,
    ): Promise<ListMonitoringProviderBillingFetchConfigurationsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const items =
        await context.monitoringProviderBillingFetchConfigurationService.list(
          workspaceId,
        );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `billing-fetch-configurations:${workspaceId}`,
      );
    },
  );

  app.patch<{
    Body: UpdateMonitoringProviderBillingFetchConfigurationRequest;
    Params: { configurationId: string };
  }>(
    "/v1/monitoring/billing-fetch-configurations/:configurationId",
    async (
      request,
    ): Promise<MonitoringProviderBillingFetchConfigurationResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const { configurationId } =
        monitoringProviderBillingFetchConfigurationParamsSchema.parse(
          request.params,
        );
      const input =
        updateMonitoringProviderBillingFetchConfigurationSchema.parse(
          request.body,
        ) as UpdateMonitoringProviderBillingFetchConfigurationRequest;
      return context.monitoringProviderBillingFetchConfigurationService.update(
        workspaceId,
        configurationId,
        subject,
        input,
      );
    },
  );

  app.get<{
    Querystring: { configurationId?: string; limit?: number | string };
  }>(
    "/v1/monitoring/billing-fetch-runs",
    async (
      request,
    ): Promise<ListMonitoringProviderBillingFetchRunsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const query = listMonitoringProviderBillingFetchRunsSchema.parse(
        request.query,
      );
      const items =
        await context.monitoringProviderBillingFetchConfigurationService.runs(
          workspaceId,
          200,
          query.configurationId,
        );
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `billing-fetch-runs:${workspaceId}:${query.configurationId ?? "all"}`,
      );
    },
  );

  app.post<{
    Body: ImportMonitoringProviderBillingExportRequest;
  }>(
    "/v1/monitoring/billing-imports",
    async (
      request,
      reply,
    ): Promise<ImportMonitoringProviderBillingExportResponse> => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const input = importMonitoringProviderBillingExportSchema.parse(
        request.body,
      ) as ImportMonitoringProviderBillingExportRequest;
      const saved =
        await context.monitoringProviderBillingImportService.importExport(
          workspaceId,
          subject,
          input,
        );
      reply.code(saved.created ? 201 : 200);
      return {
        created: saved.created,
        import: saved.record,
        rows: saved.rows,
      };
    },
  );

  app.get<{
    Querystring: { limit?: number | string; provider?: string };
  }>(
    "/v1/monitoring/billing-imports",
    async (
      request,
    ): Promise<ListMonitoringProviderBillingImportsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listMonitoringProviderBillingImportsSchema.parse(
        request.query,
      );
      const items = await context.monitoringProviderBillingImportService.list({
        limit: 200,
        ...(query.provider ? { provider: query.provider } : {}),
        workspaceId,
      });
      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `billing-imports:${workspaceId}:${query.provider ?? "all"}`,
      );
    },
  );

  app.get<{ Params: { importId: string } }>(
    "/v1/monitoring/billing-imports/:importId/rows",
    async (
      request,
    ): Promise<ListMonitoringProviderBillingImportRowsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { importId } =
        monitoringProviderBillingImportParamsSchema.parse(request.params);
      const items = await context.monitoringProviderBillingImportService.rows(
        workspaceId,
        importId,
      );
      return { items };
    },
  );

  app.get<{
    Querystring: {
      from?: string;
      limit?: number | string;
      provider?: string;
      status?: MonitoringRunStatus;
      to?: string;
      workId?: string;
    };
  }>(
    "/v1/monitoring/runs",
    async (request): Promise<ListMonitoringRunsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listMonitoringRunsSchema.parse(request.query);
      const items = await context.monitoringRunQueryService.list({
        ...(query.from ? { from: query.from } : {}),
        limit: 200,
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.workId ? { workId: query.workId } : {}),
        workspaceId,
      });

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `monitoring-runs:${workspaceId}:${query.workId ?? "all"}:${query.provider ?? "all"}:${query.status ?? "all"}:${query.from ?? "all"}:${query.to ?? "all"}`,
      );
    },
  );

  app.get<{
    Querystring: {
      from?: string;
      limit?: number | string;
      monitoringRunId?: string;
      provider?: string;
      providerRequestId?: string;
      status?: "failed" | "started" | "succeeded";
      to?: string;
      workId?: string;
    };
  }>(
    "/v1/monitoring/provider-calls",
    async (
      request,
    ): Promise<ListMonitoringProviderCallsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listMonitoringProviderCallsSchema.parse(
        request.query,
      );
      const items = await context.monitoringProviderBillingService.list({
        ...(query.from ? { from: query.from } : {}),
        limit: 200,
        ...(query.monitoringRunId
          ? { monitoringRunId: query.monitoringRunId }
          : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.providerRequestId
          ? { providerRequestId: query.providerRequestId }
          : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.workId ? { workId: query.workId } : {}),
        workspaceId,
      });

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `monitoring-provider-calls:${workspaceId}:${query.workId ?? "all"}:${query.provider ?? "all"}:${query.status ?? "all"}:${query.monitoringRunId ?? "all"}:${query.providerRequestId ?? "all"}:${query.from ?? "all"}:${query.to ?? "all"}`,
      );
    },
  );

  app.put<{
    Body: ReconcileMonitoringProviderCallRequest;
    Params: { callId: string };
  }>(
    "/v1/monitoring/provider-calls/:callId/billing",
    async (request) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const { callId } = monitoringProviderCallParamsSchema.parse(
        request.params,
      );
      const input = reconcileMonitoringProviderCallSchema.parse(
        request.body,
      );
      const reconciliation: ReconcileMonitoringProviderCallRequest =
        input.status === "billed"
          ? {
              amountMicros: input.amountMicros,
              billableUnits: input.billableUnits,
              currency: input.currency,
              ...(input.note ? { note: input.note } : {}),
              ...(input.providerReference
                ? { providerReference: input.providerReference }
                : {}),
              status: "billed",
            }
          : {
              ...(input.note ? { note: input.note } : {}),
              ...(input.providerReference
                ? { providerReference: input.providerReference }
                : {}),
              status: "not_billed",
            };

      return context.monitoringProviderBillingService.reconcile(
        workspaceId,
        callId,
        subject,
        reconciliation,
      );
    },
  );

  app.get<{
    Params: { callId: string };
  }>(
    "/v1/monitoring/provider-calls/:callId/billing",
    async (
      request,
    ): Promise<ListMonitoringProviderBillingRecordsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { callId } = monitoringProviderCallParamsSchema.parse(
        request.params,
      );
      const items =
        await context.monitoringProviderBillingService.history(
          workspaceId,
          callId,
        );

      return { items };
    },
  );

  app.post<{
    Body: CorrectMonitoringProviderCallBillingRequest;
    Headers: { "idempotency-key": string };
    Params: { callId: string };
  }>(
    "/v1/monitoring/provider-calls/:callId/billing/corrections",
    async (request) => {
      const { subject, workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "manage_billing",
        );
      const { callId } = monitoringProviderCallParamsSchema.parse(
        request.params,
      );
      const headers = idempotencyHeadersSchema.parse(request.headers);
      const input = correctMonitoringProviderCallBillingSchema.parse(
        request.body,
      ) as CorrectMonitoringProviderCallBillingRequest;

      return context.monitoringProviderBillingService.correct(
        workspaceId,
        callId,
        subject,
        headers["idempotency-key"],
        input,
      );
    },
  );

  app.get<{
    Querystring: {
      from?: string;
      provider?: string;
      to?: string;
      workId?: string;
    };
  }>(
    "/v1/monitoring/runs/summary",
    async (request): Promise<MonitoringRunSummaryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = summarizeMonitoringRunsSchema.parse(request.query);

      return context.monitoringRunQueryService.summarize({
        ...(query.from ? { from: query.from } : {}),
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.workId ? { workId: query.workId } : {}),
        workspaceId,
      });
    },
  );

  app.get<{ Querystring: { workId?: string } }>(
    "/v1/monitoring/allowlist",
    async (
      request,
    ): Promise<ListMonitoringAllowlistEntriesResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listAllowlistEntriesSchema.parse(request.query);
      const items = await context.monitoringAllowlistService.list(
        workspaceId,
        query.workId,
      );

      return context.cursorPagination.page(
        items,
        context.cursorPagination.parseQuery(request.query),
        `monitoring-allowlist:${workspaceId}:${query.workId ?? "all"}`,
      );
    },
  );

  app.post<{ Body: CreateMonitoringAllowlistEntryRequest }>(
    "/v1/monitoring/allowlist",
    async (
      request,
      reply,
    ): Promise<MonitoringAllowlistEntryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = createAllowlistEntrySchema.parse(request.body);
      const result = await context.monitoringAllowlistService.create({
        domain: input.domain,
        ...(input.includeSubdomains !== undefined
          ? { includeSubdomains: input.includeSubdomains }
          : {}),
        ...(input.note ? { note: input.note } : {}),
        ...(input.workId ? { workId: input.workId } : {}),
        workspaceId,
      });

      return reply
        .code(result.created ? 201 : 200)
        .send(result.entry);
    },
  );

  app.patch<{
    Body: UpdateMonitoringAllowlistEntryRequest;
    Params: { entryId: string };
  }>(
    "/v1/monitoring/allowlist/:entryId",
    async (request): Promise<MonitoringAllowlistEntryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { entryId } = allowlistEntryParamsSchema.parse(
        request.params,
      );
      const input = updateAllowlistEntrySchema.parse(request.body);

      return context.monitoringAllowlistService.update(
        workspaceId,
        entryId,
        {
          ...(input.domain !== undefined
            ? { domain: input.domain }
            : {}),
          ...(input.includeSubdomains !== undefined
            ? { includeSubdomains: input.includeSubdomains }
            : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.workId !== undefined
            ? { workId: input.workId }
            : {}),
        },
      );
    },
  );

  app.post<{ Params: { entryId: string } }>(
    "/v1/monitoring/allowlist/:entryId/reclassify",
    async (
      request,
    ): Promise<ReclassifyMonitoringAllowlistEntryResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { entryId } = allowlistEntryParamsSchema.parse(
        request.params,
      );

      return context.monitoringAllowlistReclassificationService.reclassify(
        workspaceId,
        entryId,
      );
    },
  );

  app.delete<{ Params: { entryId: string } }>(
    "/v1/monitoring/allowlist/:entryId",
    async (request, reply): Promise<void> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { entryId } = allowlistEntryParamsSchema.parse(
        request.params,
      );

      await context.monitoringAllowlistService.remove(
        workspaceId,
        entryId,
      );
      return reply.code(204).send();
    },
  );

  app.get<{ Querystring: { workId?: string } }>(
    "/v1/detections",
    async (request): Promise<ListDetectionsResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const query = listDetectionsSchema.parse(request.query);
      const scope = `detections:${workspaceId}:${query.workId ?? "all"}`;
      const pageQuery = context.cursorPagination.parseKeysetQuery(
        request.query,
        scope,
      );
      if (pageQuery.legacyOffset !== undefined) {
        return context.cursorPagination.page(
          await context.monitoringService.list(workspaceId, query.workId),
          pageQuery,
          scope,
        );
      }
      const items = await context.monitoringService.listPage({
        ...(pageQuery.after
          ? {
              after: {
                id: pageQuery.after.id,
                lastSeenAt: pageQuery.after.sortValue,
              },
            }
          : {}),
        limit: pageQuery.limit + 1,
        workspaceId,
        ...(query.workId ? { workId: query.workId } : {}),
      });
      return context.cursorPagination.keysetPage(
        items,
        pageQuery,
        scope,
        (item) => ({ id: item.id, sortValue: item.lastSeenAt }),
      );
    },
  );

  app.get<{ Params: { detectionId: string } }>(
    "/v1/detections/:detectionId",
    async (request): Promise<DetectionResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "read",
        );
      const { detectionId } = detectionParamsSchema.parse(request.params);
      return context.monitoringService.get(workspaceId, detectionId);
    },
  );

  app.post<{ Body: RecordDetectionRequest }>(
    "/v1/detections",
    async (request, reply): Promise<DetectionResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const input = recordDetectionSchema.parse(request.body);
      const detection = await context.monitoringService.record({
        ...(input.detectedAt ? { detectedAt: input.detectedAt } : {}),
        ...(input.fingerprint ? { fingerprint: input.fingerprint } : {}),
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
        ...(input.providerResultId
          ? { providerResultId: input.providerResultId }
          : {}),
        ...(input.providerScore !== undefined
          ? { providerScore: input.providerScore }
          : {}),
        matchType: input.matchType,
        provider: input.provider,
        sourceUrl: input.sourceUrl,
        workId: input.workId,
        workspaceId,
      });

      return reply
        .code(detection.occurrenceCount === 1 ? 201 : 200)
        .send(detection);
    },
  );

  app.patch<{
    Body: ReviewDetectionRequest;
    Params: { detectionId: string };
  }>(
    "/v1/detections/:detectionId/review",
    async (request): Promise<DetectionResponse> => {
      const { workspaceId } =
        await context.workspaceAccess.requireWorkspacePermission(
          request,
          "write",
        );
      const { detectionId } = detectionParamsSchema.parse(request.params);
      const input = reviewDetectionSchema.parse(request.body);

      return context.monitoringService.review(
        workspaceId,
        detectionId,
        input.status,
        input.note,
      );
    },
  );
}
