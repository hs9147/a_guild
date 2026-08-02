import type {
  UpdateWorkMetadataRequest,
  WorkResponse,
  WorkStatus,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  Work,
  type CreateWorkCommand,
  type WorkDependencies,
} from "../model/work.js";
import type { WorkRepository } from "../ports/work-repository.js";

export class WorkService {
  constructor(
    private readonly repository: WorkRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async create(
    command: CreateWorkCommand,
    createdBySubject = "system",
  ): Promise<WorkResponse> {
    const work = Work.create(
      { ...command, createdBySubject },
      this.dependencies,
    );
    const snapshot = work.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "work",
        occurredAt: snapshot.createdAt,
        payload: {
          createdBySubject: snapshot.createdBySubject,
          revisionNumber: snapshot.currentRevisionNumber,
          status: snapshot.status,
        },
        type: "work.created",
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );

    await this.repository.save(work, [event]);
    return snapshot;
  }

  list(workspaceId: string): Promise<WorkResponse[]> {
    return this.repository.findAllByWorkspace(workspaceId);
  }

  async get(workspaceId: string, workId: string): Promise<WorkResponse> {
    const snapshot = await this.repository.findById(workspaceId, workId);
    if (!snapshot) throw new DomainNotFoundError("작품을 찾을 수 없습니다.");
    return snapshot;
  }

  async reviseMetadata(
    workspaceId: string,
    workId: string,
    changedBySubject: string,
    input: UpdateWorkMetadataRequest,
  ): Promise<WorkResponse> {
    const work = Work.restore(await this.get(workspaceId, workId));
    if (
      !work.reviseMetadata(
        input,
        changedBySubject,
        this.dependencies.clock,
      )
    ) {
      return work.snapshot();
    }
    const snapshot = work.snapshot();
    await this.repository.save(work, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "work",
          occurredAt: snapshot.updatedAt,
          payload: {
            revisionNumber: snapshot.currentRevisionNumber,
          },
          type: "work.metadata.revised",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return snapshot;
  }

  async changeStatus(
    workspaceId: string,
    workId: string,
    status: WorkStatus,
  ): Promise<WorkResponse> {
    const snapshot = await this.repository.findById(workspaceId, workId);

    if (!snapshot) {
      throw new DomainNotFoundError("작품을 찾을 수 없습니다.");
    }

    const work = Work.restore(snapshot);
    const changed = snapshot.status !== status;

    if (status === "draft") {
      if (snapshot.status !== "draft") {
        throw new DomainConflictError(
          `${snapshot.status} 작품을 draft 상태로 되돌릴 수 없습니다.`,
        );
      }
    } else if (status === "active") {
      work.activate(this.dependencies.clock);
    } else if (status === "archived") {
      work.archive(this.dependencies.clock);
    }

    const updated = work.snapshot();
    const events = changed
      ? [
          createOutboxEvent(
            {
              aggregateId: updated.id,
              aggregateType: "work",
              occurredAt: updated.updatedAt,
              payload: {
                fromStatus: snapshot.status,
                toStatus: updated.status,
              },
              type:
                updated.status === "active"
                  ? "work.activated"
                  : "work.archived",
              workspaceId: updated.workspaceId,
            },
            this.dependencies,
          ),
        ]
      : [];

    await this.repository.save(work, events);
    return updated;
  }
}
