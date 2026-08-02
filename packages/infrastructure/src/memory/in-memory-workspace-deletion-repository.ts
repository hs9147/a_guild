import type {
  OutboxEvent,
  WorkspaceDeletionObject,
  WorkspaceDeletionObjectStoreKind,
  WorkspaceDeletionPlan,
  WorkspaceDeletionRepository,
  WorkspaceDeletionRequest,
  WorkspaceDeletionSnapshot,
  WorkspaceRepository,
} from "@artist-guild/domain";

export type InMemoryWorkspaceDeletionPlanFactory = (
  workspaceId: string,
  at: string,
) => WorkspaceDeletionPlan;

export class InMemoryWorkspaceDeletionRepository
  implements WorkspaceDeletionRepository
{
  private readonly requests = new Map<string, WorkspaceDeletionSnapshot>();
  private readonly objects = new Map<string, WorkspaceDeletionObject[]>();

  constructor(
    private readonly workspaces: WorkspaceRepository,
    private readonly planFactory: InMemoryWorkspaceDeletionPlanFactory =
      () => ({
        heldWorkIds: [],
        inventory: {
          deletableObjects: 0,
          deletableWorks: 0,
          retainedObjects: 0,
          retainedWorks: 0,
          totalObjects: 0,
          totalWorks: 0,
        },
        objects: [],
        retentionExceptions: [],
      }),
  ) {}

  async inventory(workspaceId: string, at: string) {
    return structuredClone(this.planFactory(workspaceId, at));
  }

  async create(
    request: WorkspaceDeletionRequest,
    objects: WorkspaceDeletionObject[],
    _event: OutboxEvent,
  ) {
    const snapshot = request.snapshot();
    this.requests.set(snapshot.id, snapshot);
    this.objects.set(snapshot.id, structuredClone(objects));
    await this.workspaces.setDeletionLifecycle(
      snapshot.workspaceId,
      "pending_deletion",
      snapshot.id,
      snapshot.updatedAt,
    );
  }

  async save(request: WorkspaceDeletionRequest, _event: OutboxEvent) {
    const snapshot = request.snapshot();
    this.requests.set(snapshot.id, snapshot);
    if (snapshot.status === "cancelled") {
      await this.workspaces.setDeletionLifecycle(
        snapshot.workspaceId,
        "active",
        undefined,
        snapshot.updatedAt,
      );
    }
  }

  async complete(
    request: WorkspaceDeletionRequest,
    _heldWorkIds: string[],
    _event: OutboxEvent,
  ) {
    const snapshot = request.snapshot();
    this.requests.set(snapshot.id, snapshot);
    await this.workspaces.setDeletionLifecycle(
      snapshot.workspaceId,
      "deleted",
      snapshot.id,
      snapshot.completedAt ?? snapshot.updatedAt,
    );
  }

  async findActiveByWorkspace(workspaceId: string) {
    const snapshot = [...this.requests.values()].find(
      (request) =>
        request.workspaceId === workspaceId &&
        ["scheduled", "executing", "failed"].includes(request.status),
    );
    return snapshot ? structuredClone(snapshot) : null;
  }

  async findById(workspaceId: string, requestId: string) {
    const snapshot = this.requests.get(requestId);
    return snapshot?.workspaceId === workspaceId
      ? structuredClone(snapshot)
      : null;
  }

  async listByWorkspace(workspaceId: string) {
    return [...this.requests.values()]
      .filter((request) => request.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
      .map((request) => structuredClone(request));
  }

  async listObjects(workspaceId: string, requestId: string) {
    const request = await this.findById(workspaceId, requestId);
    return request ? structuredClone(this.objects.get(requestId) ?? []) : [];
  }

  markObjectDeleted(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    at: string,
  ) {
    return this.updateObject(workspaceId, requestId, storeKind, objectKey, "deleted", undefined, at);
  }

  markObjectFailed(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    error: string,
    at: string,
  ) {
    return this.updateObject(workspaceId, requestId, storeKind, objectKey, "failed", error, at);
  }

  private async updateObject(
    workspaceId: string,
    requestId: string,
    storeKind: WorkspaceDeletionObjectStoreKind,
    objectKey: string,
    status: "deleted" | "failed",
    error: string | undefined,
    at: string,
  ) {
    if (!(await this.findById(workspaceId, requestId))) return;
    const objects = this.objects.get(requestId) ?? [];
    const object = objects.find(
      (item) => item.storeKind === storeKind && item.objectKey === objectKey,
    );
    if (!object) return;
    object.status = status;
    object.attempts += 1;
    object.updatedAt = at;
    if (error) object.lastError = error;
    else delete object.lastError;
  }
}
