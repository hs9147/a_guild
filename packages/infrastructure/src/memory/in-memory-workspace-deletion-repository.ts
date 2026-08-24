import type {
  ClaimDueWorkspaceDeletionsInput,
  ClaimDueWorkspaceDeletionBackupProofsInput,
  OutboxEvent,
  WorkspaceDeletionObject,
  WorkspaceDeletionObjectStoreKind,
  WorkspaceDeletionPlan,
  WorkspaceDeletionRepository,
  WorkspaceDeletionBackupProofRepository,
  RecordWorkspaceDeletionBackupCheckInput,
  WorkspaceDeletionRequest,
  WorkspaceDeletionSnapshot,
  WorkspaceRepository,
} from "@artist-guild/domain";

export type InMemoryWorkspaceDeletionPlanFactory = (
  workspaceId: string,
  at: string,
) => WorkspaceDeletionPlan;

export class InMemoryWorkspaceDeletionRepository
  implements
    WorkspaceDeletionRepository,
    WorkspaceDeletionBackupProofRepository
{
  private readonly requests = new Map<string, WorkspaceDeletionSnapshot>();
  private readonly objects = new Map<string, WorkspaceDeletionObject[]>();
  private readonly claims = new Map<
    string,
    { claimedUntil: string; workerId: string }
  >();
  private readonly backupProofClaims = new Map<
    string,
    { claimedUntil: string; workerId: string }
  >();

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

  async claimDue(input: ClaimDueWorkspaceDeletionsInput) {
    const candidates = [...this.requests.values()]
      .filter((request) => {
        const claim = this.claims.get(request.id);
        if (claim && claim.claimedUntil > input.now) return false;
        if (request.scheduledFor > input.now) return false;
        if (request.status === "scheduled") return true;
        if (request.status === "failed") {
          return request.updatedAt <= input.failedBefore;
        }
        return request.status === "executing";
      })
      .sort(
        (left, right) =>
          left.scheduledFor.localeCompare(right.scheduledFor) ||
          left.id.localeCompare(right.id),
      )
      .slice(0, input.limit);
    for (const request of candidates) {
      this.claims.set(request.id, {
        claimedUntil: input.claimedUntil,
        workerId: input.workerId,
      });
    }
    return candidates.map((request) => ({
      requestId: request.id,
      workspaceId: request.workspaceId,
    }));
  }

  async claimDueBackupProofs(
    input: ClaimDueWorkspaceDeletionBackupProofsInput,
  ) {
    const candidates = [...this.requests.values()]
      .filter((request) => {
        const proof = request.backupDeletionProof;
        if (!proof || proof.status === "verified") return false;
        if (proof.checkedAt && proof.checkedAt > input.retryBefore) return false;
        const claim = this.backupProofClaims.get(request.id);
        return !claim || claim.claimedUntil <= input.now;
      })
      .sort((left, right) =>
        (left.backupDeletionProof?.checkedAt ?? "").localeCompare(
          right.backupDeletionProof?.checkedAt ?? "",
        ) || left.id.localeCompare(right.id),
      )
      .slice(0, input.limit);
    for (const request of candidates) {
      this.backupProofClaims.set(request.id, {
        claimedUntil: input.claimedUntil,
        workerId: input.workerId,
      });
    }
    return candidates.map((request) => ({
      boundaryAt: request.backupDeletionProof!.boundaryAt,
      claimOwner: input.workerId,
      requestId: request.id,
      workspaceId: request.workspaceId,
    }));
  }

  async recordBackupCheck(
    input: RecordWorkspaceDeletionBackupCheckInput,
    _event?: OutboxEvent,
  ) {
    const snapshot = this.requests.get(input.requestId);
    const claim = this.backupProofClaims.get(input.requestId);
    if (
      !snapshot?.backupDeletionProof ||
      snapshot.workspaceId !== input.workspaceId ||
      snapshot.backupDeletionProof.status === "verified" ||
      claim?.workerId !== input.claimOwner
    ) {
      throw new Error("백업 증명 claim을 잃었거나 이미 검증되었습니다.");
    }
    const proof = snapshot.backupDeletionProof;
    proof.attempts += 1;
    proof.blockingRecoveryPointCount = input.blockingRecoveryPointCount;
    proof.checkedAt = input.checkedAt;
    proof.status = input.status;
    if (input.evidenceSha256) proof.evidenceSha256 = input.evidenceSha256;
    else delete proof.evidenceSha256;
    if (input.lastError) proof.lastError = input.lastError;
    else delete proof.lastError;
    if (input.status === "verified") proof.verifiedAt = input.checkedAt;
    else delete proof.verifiedAt;
    this.backupProofClaims.delete(input.requestId);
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

  async save(
    request: WorkspaceDeletionRequest,
    _event: OutboxEvent,
    expectedUpdatedAt: string,
  ) {
    const snapshot = request.snapshot();
    if (this.requests.get(snapshot.id)?.updatedAt !== expectedUpdatedAt) {
      throw new Error("삭제 요청이 동시에 변경되었습니다.");
    }
    this.requests.set(snapshot.id, snapshot);
    if (snapshot.status !== "executing") this.claims.delete(snapshot.id);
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
    expectedUpdatedAt: string,
  ) {
    const snapshot = request.snapshot();
    if (this.requests.get(snapshot.id)?.updatedAt !== expectedUpdatedAt) {
      throw new Error("삭제 요청이 동시에 변경되었습니다.");
    }
    this.requests.set(snapshot.id, snapshot);
    this.claims.delete(snapshot.id);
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
