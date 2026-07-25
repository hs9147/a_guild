import type { WorkResponse, WorkStatus } from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
} from "../errors.js";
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

  async create(command: CreateWorkCommand): Promise<WorkResponse> {
    const work = Work.create(command, this.dependencies);
    await this.repository.save(work);
    return work.snapshot();
  }

  list(workspaceId: string): Promise<WorkResponse[]> {
    return this.repository.findAllByWorkspace(workspaceId);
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

    await this.repository.save(work);
    return work.snapshot();
  }
}
