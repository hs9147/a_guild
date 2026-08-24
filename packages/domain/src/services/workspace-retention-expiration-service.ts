import { DomainConflictError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  ClaimedWorkspaceRetentionExpiration,
  WorkspaceRetentionExpirationRepository,
  WorkspaceRetentionExpirationStores,
} from "../ports/workspace-retention-expiration-repository.js";

export class WorkspaceRetentionExpirationService {
  constructor(
    private readonly repository: WorkspaceRetentionExpirationRepository,
    private readonly stores: WorkspaceRetentionExpirationStores,
    private readonly dependencies: WorkDependencies,
  ) {}

  async executeSystem(
    claim: ClaimedWorkspaceRetentionExpiration,
  ): Promise<void> {
    try {
      const objects = await this.repository.listRetentionExpirationObjects(claim);
      for (const object of objects) {
        if (object.status === "deleted") continue;
        const store = this.stores[object.storeKind];
        if (!store) {
          throw new Error(`${object.storeKind} 보존 만료 파기 저장소가 구성되지 않았습니다.`);
        }
        try {
          await store.deleteObject(object.objectKey);
          await this.repository.markRetentionExpirationObjectDeleted(
            claim,
            object,
            this.dependencies.clock.now().toISOString(),
          );
        } catch (error) {
          await this.repository.markRetentionExpirationObjectFailed(
            claim,
            object,
            errorMessage(error),
            this.dependencies.clock.now().toISOString(),
          );
          throw error;
        }
      }
      const completedAt = this.dependencies.clock.now().toISOString();
      await this.repository.completeRetentionExpiration(
        claim,
        completedAt,
        createOutboxEvent(
          {
            aggregateId: claim.requestId,
            aggregateType: "workspace_deletion",
            payload: { completedAt, retainedUntil: claim.retainedUntil },
            type: "workspace.retention.expiration.completed",
            workspaceId: claim.workspaceId,
          },
          this.dependencies,
        ),
      );
    } catch (error) {
      await this.repository.failRetentionExpiration(
        claim,
        errorMessage(error),
        this.dependencies.clock.now().toISOString(),
      );
      throw new DomainConflictError(
        "보존 만료 파기에 실패했습니다. 객체 잠금과 실패 원장을 확인한 뒤 재시도합니다.",
      );
    }
  }
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message.trim() || "알 수 없는 보존 만료 파기 오류").slice(0, 2_000);
}
