import type {
  CaseCounterparty,
  RightsCaseResponse,
  RightsCaseStatus,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  RightsCase,
  type RightsCaseDependencies,
} from "../model/rights-case.js";
import type { CaseRepository } from "../ports/case-repository.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";

export class CaseService {
  constructor(
    private readonly works: WorkRepository,
    private readonly detections: DetectionRepository,
    private readonly cases: CaseRepository,
    private readonly dependencies: RightsCaseDependencies,
  ) {}

  list(workspaceId: string): Promise<RightsCaseResponse[]> {
    return this.cases.findAllByWorkspace(workspaceId);
  }

  listPage(input: {
    after?: { id: string; updatedAt: string };
    limit: number;
    workspaceId: string;
  }): Promise<RightsCaseResponse[]> {
    return this.cases.findPageByWorkspace(input);
  }

  async get(
    workspaceId: string,
    caseId: string,
  ): Promise<RightsCaseResponse> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);
    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }
    return rightsCase;
  }

  async createFromDetection(
    workspaceId: string,
    detectionId: string,
    note?: string,
    counterparty?: CaseCounterparty,
  ): Promise<RightsCaseResponse> {
    const existing = await this.cases.findByDetectionId(
      workspaceId,
      detectionId,
    );

    if (existing) {
      return existing;
    }

    const detection = await this.detections.findById(
      workspaceId,
      detectionId,
    );

    if (!detection) {
      throw new DomainNotFoundError("탐지 결과를 찾을 수 없습니다.");
    }

    if (detection.reviewStatus !== "suspected_infringement") {
      throw new DomainConflictError(
        "무단 사용 의심으로 판정한 탐지 결과만 사건으로 전환할 수 있습니다.",
      );
    }

    const work = await this.works.findById(workspaceId, detection.workId);

    if (!work) {
      throw new DomainNotFoundError("연결된 작품을 찾을 수 없습니다.");
    }

    const rightsCase = RightsCase.create(
      {
        ...(counterparty ? { counterparty } : {}),
        detectionId,
        ...(note ? { note } : {}),
        subjectUrl: detection.sourceUrl,
        title: `${work.title} 무단 사용 의심`,
        workId: work.id,
        workspaceId,
      },
      this.dependencies,
    );

    const snapshot = rightsCase.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "case",
        occurredAt: snapshot.createdAt,
        payload: {
          detectionId: snapshot.detectionId,
          status: snapshot.status,
          workId: snapshot.workId,
        },
        type: "case.created",
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );

    await this.cases.save(rightsCase, [event]);
    return snapshot;
  }

  async changeStatus(
    workspaceId: string,
    caseId: string,
    status: RightsCaseStatus,
    note?: string,
  ): Promise<RightsCaseResponse> {
    const snapshot = await this.cases.findById(workspaceId, caseId);

    if (!snapshot) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const rightsCase = RightsCase.restore(snapshot);
    rightsCase.transitionTo(status, note, this.dependencies);
    const updated = rightsCase.snapshot();
    const events =
      snapshot.status === updated.status
        ? []
        : [
            createOutboxEvent(
              {
                aggregateId: updated.id,
                aggregateType: "case",
                occurredAt: updated.updatedAt,
                payload: {
                  fromStatus: snapshot.status,
                  toStatus: updated.status,
                  workId: updated.workId,
                },
                type: "case.status.changed",
                workspaceId: updated.workspaceId,
              },
              this.dependencies,
            ),
          ];

    await this.cases.save(rightsCase, events);
    return updated;
  }

  async updateDetails(
    workspaceId: string,
    caseId: string,
    input: {
      counterparty?: CaseCounterparty | null;
      resolution?: { outcome: string; reason: string };
    },
    updatedBySubject: string,
  ): Promise<RightsCaseResponse> {
    const snapshot = await this.cases.findById(workspaceId, caseId);

    if (!snapshot) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const rightsCase = RightsCase.restore(snapshot);
    const changed = rightsCase.updateDetails(
      input,
      updatedBySubject,
      this.dependencies,
    );
    const updated = rightsCase.snapshot();
    const events = changed
      ? [
          createOutboxEvent(
            {
              aggregateId: updated.id,
              aggregateType: "case",
              occurredAt: updated.updatedAt,
              payload: {
                counterpartyUpdated:
                  JSON.stringify(snapshot.counterparty) !==
                  JSON.stringify(updated.counterparty),
                resolutionRecorded:
                  !snapshot.resolution && Boolean(updated.resolution),
                status: updated.status,
                workId: updated.workId,
              },
              type: "case.details.updated",
              workspaceId: updated.workspaceId,
            },
            this.dependencies,
          ),
        ]
      : [];

    await this.cases.save(rightsCase, events);
    return updated;
  }
}
