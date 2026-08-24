import type {
  CreateSubjectActivityDisclosureRequest,
  CreateSubjectActivityDisclosureResponse,
  ListSubjectActivityDisclosuresResponse,
  SubjectActivityDisclosureResponse,
} from "@artist-guild/contracts";
import type { FastifyInstance } from "fastify";

import type { AppContext } from "../../app-context.js";
import { HttpRequestError } from "../../http-errors.js";

export function registerActivityDisclosureRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  app.post<{ Body: CreateSubjectActivityDisclosureRequest }>(
    "/v1/activity-disclosures",
    async (request, reply): Promise<CreateSubjectActivityDisclosureResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const body = request.body;
      if (!body || body.consentAcknowledged !== true) {
        throw new HttpRequestError(
          400,
          "activity_disclosure_consent_required",
          "활동 사실 공개에 명시적으로 동의해야 합니다.",
        );
      }
      const result = await context.subjectActivityDisclosureService.create({
        ...(principal.issuer ? { applicantIssuer: principal.issuer } : {}),
        applicantSubject: principal.subject,
        consentAcknowledged: true,
        ...(body.expiresInSeconds !== undefined
          ? { expiresInSeconds: body.expiresInSeconds }
          : {}),
        purpose: body.purpose,
        reviewerIssuer: requiredString(body.reviewerIssuer, "reviewerIssuer"),
        reviewerSubject: requiredString(body.reviewerSubject, "reviewerSubject"),
      });
      return reply
        .code(201)
        .header("cache-control", "private, no-store")
        .send(result);
    },
  );

  app.get(
    "/v1/activity-disclosures",
    async (request, reply): Promise<ListSubjectActivityDisclosuresResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const items = await context.subjectActivityDisclosureService.list(
        principal.issuer,
        principal.subject,
      );
      return reply
        .header("cache-control", "private, no-store")
        .send({ items });
    },
  );

  app.get<{ Params: { disclosureId: string } }>(
    "/v1/activity-disclosures/:disclosureId",
    async (request, reply): Promise<SubjectActivityDisclosureResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const accessToken = request.headers["x-activity-disclosure-token"];
      if (typeof accessToken !== "string" || !accessToken.trim()) {
        throw new HttpRequestError(
          401,
          "activity_disclosure_token_required",
          "x-activity-disclosure-token 헤더가 필요합니다.",
        );
      }
      const result = await context.subjectActivityDisclosureService.getForReviewer({
        accessToken,
        id: request.params.disclosureId,
        ...(principal.issuer ? { reviewerIssuer: principal.issuer } : {}),
        reviewerSubject: principal.subject,
      });
      return reply
        .header("cache-control", "private, no-store")
        .send(result);
    },
  );

  app.delete<{ Params: { disclosureId: string } }>(
    "/v1/activity-disclosures/:disclosureId",
    async (request, reply): Promise<SubjectActivityDisclosureResponse> => {
      const principal = await context.workspaceAccess.authenticate(request);
      const result = await context.subjectActivityDisclosureService.revoke({
        ...(principal.issuer ? { applicantIssuer: principal.issuer } : {}),
        applicantSubject: principal.subject,
        id: request.params.disclosureId,
      });
      return reply
        .header("cache-control", "private, no-store")
        .send(result);
    },
  );
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpRequestError(
      400,
      "invalid_request",
      `${field} 값이 필요합니다.`,
    );
  }
  return value;
}
