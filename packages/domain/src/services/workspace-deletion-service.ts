import { createHash } from "node:crypto";

import type {
  WorkspaceDeletionRequestResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { WorkspaceDeletionRequest } from "../model/workspace-deletion.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  ObjectDeletionStore,
  WorkspaceDeletionObjectStoreKind,
  WorkspaceDeletionRepository,
} from "../ports/workspace-deletion-repository.js";
import type { WorkspaceRepository } from "../ports/workspace-repository.js";

export interface WorkspaceDeletionServiceOptions {
  gracePeriodMs?: number;
  policyVersion?: string;
}

export class WorkspaceDeletionService {
  private readonly gracePeriodMs: number;
  private readonly policyVersion: string;

  constructor(
    private readonly workspaces: WorkspaceRepository,
    private readonly requests: WorkspaceDeletionRepository,
    private readonly stores: Partial<
      Record<WorkspaceDeletionObjectStoreKind, ObjectDeletionStore>
    >,
    private readonly dependencies: WorkDependencies,
    options: WorkspaceDeletionServiceOptions = {},
  ) {
    this.gracePeriodMs = options.gracePeriodMs ?? 7 * 24 * 60 * 60 * 1_000;
    this.policyVersion = options.policyVersion?.trim() || "workspace-deletion-v1";
  }

  async request(
    workspaceId: string,
    subject: string,
    confirmation: string,
  ): Promise<WorkspaceDeletionRequestResponse> {
    await this.requireOwner(workspaceId, subject);
    if (confirmation !== workspaceId) {
      throw new DomainValidationError(
        "삭제 확인 값은 작업공간 식별자와 정확히 일치해야 합니다.",
      );
    }
    const active = await this.requests.findActiveByWorkspace(workspaceId);
    if (active) return WorkspaceDeletionRequest.restore(active).response();
    const now = this.dependencies.clock.now();
    const plan = await this.requests.inventory(workspaceId, now.toISOString());
    const request = WorkspaceDeletionRequest.create({
      id: this.dependencies.ids.next(),
      inventory: plan.inventory,
      policyVersion: this.policyVersion,
      requestedAt: now.toISOString(),
      requestedBySubjectHash: subjectHash(subject),
      retentionExceptions: plan.retentionExceptions,
      scheduledFor: new Date(now.getTime() + this.gracePeriodMs).toISOString(),
      workspaceId,
    });
    const snapshot = request.snapshot();
    await this.requests.create(
      request,
      plan.objects,
      event(request, "workspace.deletion.requested", this.dependencies, {
        deletableObjects: snapshot.inventory.deletableObjects,
        retainedObjects: snapshot.inventory.retainedObjects,
        scheduledFor: snapshot.scheduledFor,
      }),
    );
    return request.response();
  }

  async get(workspaceId: string, requestId: string, subject: string) {
    const request = await this.required(workspaceId, requestId);
    await this.requireOwnerOrRequester(workspaceId, subject, request);
    return request.response();
  }

  async list(workspaceId: string, subject: string) {
    await this.requireOwner(workspaceId, subject);
    return (await this.requests.listByWorkspace(workspaceId)).map((snapshot) =>
      WorkspaceDeletionRequest.restore(snapshot).response(),
    );
  }

  async cancel(workspaceId: string, requestId: string, subject: string) {
    await this.requireOwner(workspaceId, subject);
    const request = await this.required(workspaceId, requestId);
    const expectedUpdatedAt = request.snapshot().updatedAt;
    request.cancel(this.dependencies.clock.now());
    await this.requests.save(
      request,
      event(request, "workspace.deletion.cancelled", this.dependencies),
      expectedUpdatedAt,
    );
    return request.response();
  }

  async execute(workspaceId: string, requestId: string, subject: string) {
    await this.requireOwner(workspaceId, subject);
    return this.executeRequest(workspaceId, requestId, false);
  }

  async executeSystem(workspaceId: string, requestId: string) {
    return this.executeRequest(workspaceId, requestId, true);
  }

  private async executeRequest(
    workspaceId: string,
    requestId: string,
    allowResume: boolean,
  ) {
    const request = await this.required(workspaceId, requestId);
    if (request.snapshot().status === "executing") {
      if (!allowResume) {
        throw new DomainConflictError("이미 실행 중인 삭제 요청입니다.");
      }
    } else {
      const expectedUpdatedAt = request.snapshot().updatedAt;
      request.start(this.dependencies.clock.now());
      await this.requests.save(
        request,
        event(request, "workspace.deletion.started", this.dependencies, {
          attempt: request.snapshot().attempts,
        }),
        expectedUpdatedAt,
      );
    }

    try {
      const objects = await this.requests.listObjects(workspaceId, requestId);
      const currentPlan = await this.requests.inventory(
        workspaceId,
        this.dependencies.clock.now().toISOString(),
      );
      if (!samePlan(request.response(), objects, currentPlan)) {
        throw new Error(
          "삭제 예약 뒤 데이터 또는 보존 예외가 변경되었습니다. 요청을 취소하고 새 정책 스냅샷을 확인해야 합니다.",
        );
      }
      for (const object of objects) {
        if (object.action !== "delete" || object.status === "deleted") continue;
        const store = this.stores[object.storeKind];
        if (!store) {
          throw new Error(`${object.storeKind} 삭제 저장소가 구성되지 않았습니다.`);
        }
        try {
          await store.deleteObject(object.objectKey);
          await this.requests.markObjectDeleted(
            workspaceId,
            requestId,
            object.storeKind,
            object.objectKey,
            this.dependencies.clock.now().toISOString(),
          );
        } catch (error) {
          const message = errorMessage(error);
          await this.requests.markObjectFailed(
            workspaceId,
            requestId,
            object.storeKind,
            object.objectKey,
            message,
            this.dependencies.clock.now().toISOString(),
          );
          throw error;
        }
      }

      const expectedUpdatedAt = request.snapshot().updatedAt;
      request.complete(this.dependencies.clock.now());
      await this.requests.complete(
        request,
        currentPlan.heldWorkIds,
        event(request, "workspace.deletion.completed", this.dependencies, {
          retainedObjects: request.snapshot().inventory.retainedObjects,
          retainedWorks: request.snapshot().inventory.retainedWorks,
        }),
        expectedUpdatedAt,
      );
      return request.response();
    } catch (error) {
      const expectedUpdatedAt = request.snapshot().updatedAt;
      request.fail(errorMessage(error), this.dependencies.clock.now());
      await this.requests.save(
        request,
        event(request, "workspace.deletion.failed", this.dependencies, {
          attempt: request.snapshot().attempts,
        }),
        expectedUpdatedAt,
      );
      throw new DomainConflictError(
        "작업공간 삭제 실행에 실패했습니다. 실패 원장을 확인한 뒤 재시도할 수 있습니다.",
      );
    }
  }

  private async required(workspaceId: string, requestId: string) {
    const snapshot = await this.requests.findById(workspaceId, requestId);
    if (!snapshot) throw new DomainNotFoundError("삭제 요청을 찾을 수 없습니다.");
    return WorkspaceDeletionRequest.restore(snapshot);
  }

  private async requireOwner(workspaceId: string, subject: string) {
    const membership = await this.workspaces.findMembership(workspaceId, subject.trim());
    if (membership?.role !== "owner") {
      throw new DomainForbiddenError("작업공간 소유자만 삭제를 관리할 수 있습니다.");
    }
  }

  private async requireOwnerOrRequester(
    workspaceId: string,
    subject: string,
    request: WorkspaceDeletionRequest,
  ) {
    const membership = await this.workspaces.findMembership(workspaceId, subject.trim());
    if (
      membership?.role !== "owner" &&
      request.snapshot().requestedBySubjectHash !== subjectHash(subject)
    ) {
      throw new DomainForbiddenError("삭제 요청을 조회할 권한이 없습니다.");
    }
  }
}

function event(
  request: WorkspaceDeletionRequest,
  type:
    | "workspace.deletion.cancelled"
    | "workspace.deletion.completed"
    | "workspace.deletion.failed"
    | "workspace.deletion.requested"
    | "workspace.deletion.started",
  dependencies: WorkDependencies,
  payload: Record<string, unknown> = {},
) {
  const snapshot = request.snapshot();
  return createOutboxEvent(
    {
      aggregateId: snapshot.id,
      aggregateType: "workspace_deletion",
      payload,
      type,
      workspaceId: snapshot.workspaceId,
    },
    dependencies,
  );
}

function subjectHash(subject: string): string {
  const normalized = subject.trim();
  if (!normalized) throw new DomainValidationError("인증 주체가 필요합니다.");
  return createHash("sha256").update(normalized).digest("hex");
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message.trim() || "알 수 없는 삭제 오류").slice(0, 2_000);
}

function samePlan(
  request: WorkspaceDeletionRequestResponse,
  storedObjects: Awaited<
    ReturnType<WorkspaceDeletionRepository["listObjects"]>
  >,
  current: Awaited<
    ReturnType<WorkspaceDeletionRepository["inventory"]>
  >,
): boolean {
  const inventoryKeys = [
    "deletableObjects",
    "deletableWorks",
    "retainedObjects",
    "retainedWorks",
    "totalObjects",
    "totalWorks",
  ] as const;
  if (
    inventoryKeys.some(
      (key) => request.inventory[key] !== current.inventory[key],
    )
  ) {
    return false;
  }
  const normalize = (
    objects: typeof storedObjects,
  ) =>
    objects
      .map((object) =>
        [
          object.storeKind,
          object.objectKey,
          object.action,
          object.retentionReason ?? "",
        ].join("\u0000"),
      )
      .sort();
  return (
    JSON.stringify(normalize(storedObjects)) ===
    JSON.stringify(normalize(current.objects))
  );
}
