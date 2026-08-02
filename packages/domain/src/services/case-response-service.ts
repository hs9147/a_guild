import type {
  CaseResponseResponse,
  CreateCaseResponseRequest,
  UpdateCaseResponseRequest,
} from "@artist-guild/contracts";

import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { CaseResponse } from "../model/case-response.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseRepository } from "../ports/case-repository.js";
import type { CaseResponseRepository } from "../ports/case-response-repository.js";

export class CaseResponseService {
  constructor(
    private readonly cases: CaseRepository,
    private readonly responses: CaseResponseRepository,
    private readonly dependencies: RightsCaseDependencies,
  ) {}

  async create(
    workspaceId: string,
    caseId: string,
    createdBySubject: string,
    request: CreateCaseResponseRequest,
  ): Promise<CaseResponseResponse> {
    if (!(await this.cases.findById(workspaceId, caseId))) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }
    const response = CaseResponse.create({
      ...request,
      caseId,
      createdAt: this.dependencies.clock.now().toISOString(),
      createdBySubject,
      id: this.dependencies.ids.next(),
      workspaceId,
    });
    const snapshot = response.snapshot();
    await this.responses.create(response, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "case_response",
          occurredAt: snapshot.createdAt,
          payload: {
            caseId,
            responseType: snapshot.responseType,
            revisionNumber: 1,
          },
          type: "case.response.created",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return snapshot;
  }

  async get(
    workspaceId: string,
    responseId: string,
  ): Promise<CaseResponseResponse> {
    const snapshot = await this.responses.findById(workspaceId, responseId);
    if (!snapshot) {
      throw new DomainNotFoundError("대응 문서를 찾을 수 없습니다.");
    }
    return snapshot;
  }

  async list(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseResponseResponse[]> {
    if (!(await this.cases.findById(workspaceId, caseId))) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }
    return this.responses.findAllByCase(workspaceId, caseId);
  }

  async revise(
    workspaceId: string,
    responseId: string,
    revisedBySubject: string,
    request: UpdateCaseResponseRequest,
  ): Promise<CaseResponseResponse> {
    const response = CaseResponse.restore(
      await this.requiredSnapshot(workspaceId, responseId),
    );
    if (
      !response.revise(
        { ...request, createdBySubject: revisedBySubject },
        this.dependencies.clock.now(),
      )
    ) {
      return response.snapshot();
    }
    const snapshot = response.snapshot();
    await this.responses.save(response, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "case_response",
          occurredAt: snapshot.updatedAt,
          payload: {
            caseId: snapshot.caseId,
            revisionNumber: snapshot.currentRevisionNumber,
          },
          type: "case.response.revised",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return snapshot;
  }

  async approve(
    workspaceId: string,
    responseId: string,
    approvedBySubject: string,
  ): Promise<CaseResponseResponse> {
    const response = CaseResponse.restore(
      await this.requiredSnapshot(workspaceId, responseId),
    );
    if (!response.approve(approvedBySubject, this.dependencies.clock.now())) {
      return response.snapshot();
    }
    const snapshot = response.snapshot();
    await this.responses.save(response, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "case_response",
          occurredAt: snapshot.approvedAt ?? snapshot.updatedAt,
          payload: {
            caseId: snapshot.caseId,
            revisionNumber: snapshot.approvedRevisionNumber,
          },
          type: "case.response.approved",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return snapshot;
  }

  private async requiredSnapshot(workspaceId: string, responseId: string) {
    const snapshot = await this.responses.findById(workspaceId, responseId);
    if (!snapshot) {
      throw new DomainNotFoundError("대응 문서를 찾을 수 없습니다.");
    }
    return snapshot;
  }
}
