import { createHash } from "node:crypto";

import { createOutboxEvent } from "../events/outbox-event.js";
import type { WorkDependencies } from "../model/work.js";
import type {
  BackupRecoveryPointVerification,
  BackupRecoveryPointVerifier,
  WorkspaceDeletionBackupProofRepository,
} from "../ports/workspace-deletion-backup-proof.js";

export class WorkspaceDeletionBackupProofService {
  constructor(
    private readonly repository: WorkspaceDeletionBackupProofRepository,
    private readonly verifier: BackupRecoveryPointVerifier,
    private readonly dependencies: WorkDependencies,
  ) {}

  async verifySystem(
    workspaceId: string,
    requestId: string,
    boundaryAt: string,
    claimOwner: string,
  ): Promise<"pending" | "verified"> {
    const boundary = timestamp(boundaryAt, "백업 파기 경계 시각");
    try {
      const verification = normalizeVerification(
        await this.verifier.verify(boundary),
      );
      if (verification.providerId !== this.verifier.providerId) {
        throw new Error("백업 검증 공급자 식별자가 일치하지 않습니다.");
      }
      const evidence = {
        blockingRecoveryPointCount:
          verification.blockingRecoveryPointCount,
        blockingRecoveryPointReferenceHashes:
          verification.blockingRecoveryPointReferenceHashes,
        boundaryAt: boundary,
        checkedAt: verification.checkedAt,
        ...(verification.latestBlockingRecoveryPointCreatedAt
          ? {
              latestBlockingRecoveryPointCreatedAt:
                verification.latestBlockingRecoveryPointCreatedAt,
            }
          : {}),
        providerId: verification.providerId,
        schemaVersion: 1,
        scopeReferenceHashes: verification.scopeReferenceHashes,
      };
      const evidenceSha256 = createHash("sha256")
        .update(JSON.stringify(evidence))
        .digest("hex");
      const status =
        verification.blockingRecoveryPointCount === 0
          ? "verified"
          : "pending";
      await this.repository.recordBackupCheck(
        {
          blockingRecoveryPointCount:
            verification.blockingRecoveryPointCount,
          checkedAt: verification.checkedAt,
          claimOwner,
          evidence,
          evidenceSha256,
          ...(verification.latestBlockingRecoveryPointCreatedAt
            ? {
                latestBlockingRecoveryPointCreatedAt:
                  verification.latestBlockingRecoveryPointCreatedAt,
              }
            : {}),
          providerId: verification.providerId,
          requestId,
          status,
          workspaceId,
        },
        status === "verified"
          ? createOutboxEvent(
              {
                aggregateId: requestId,
                aggregateType: "workspace_deletion",
                payload: {
                  boundaryAt: boundary,
                  evidenceSha256,
                },
                type: "workspace.deletion.backup.verified",
                workspaceId,
              },
              this.dependencies,
            )
          : undefined,
      );
      return status;
    } catch (error) {
      await this.repository.recordBackupCheck({
        blockingRecoveryPointCount: 0,
        checkedAt: this.dependencies.clock.now().toISOString(),
        claimOwner,
        lastError: errorMessage(error),
        providerId: this.verifier.providerId,
        requestId,
        status: "failed",
        workspaceId,
      });
      throw error;
    }
  }
}

function normalizeVerification(
  value: BackupRecoveryPointVerification,
): BackupRecoveryPointVerification {
  const providerId = required(value.providerId, "백업 검증 공급자", 200);
  if (!Number.isSafeInteger(value.blockingRecoveryPointCount) ||
      value.blockingRecoveryPointCount < 0 ||
      value.blockingRecoveryPointCount !==
        value.blockingRecoveryPointReferenceHashes.length) {
    throw new Error("차단 복구 지점 집계가 올바르지 않습니다.");
  }
  const checkedAt = timestamp(value.checkedAt, "백업 확인 시각");
  const blockingRecoveryPointReferenceHashes = uniqueHashes(
    value.blockingRecoveryPointReferenceHashes,
    "복구 지점 참조 해시",
  );
  if (blockingRecoveryPointReferenceHashes.length !==
      value.blockingRecoveryPointCount) {
    throw new Error("차단 복구 지점 참조가 중복되었습니다.");
  }
  const scopeReferenceHashes = uniqueHashes(
    value.scopeReferenceHashes,
    "백업 범위 참조 해시",
  );
  if (scopeReferenceHashes.length === 0) {
    throw new Error("검증한 백업 범위가 없습니다.");
  }
  return {
    blockingRecoveryPointCount: value.blockingRecoveryPointCount,
    blockingRecoveryPointReferenceHashes,
    checkedAt,
    ...(value.latestBlockingRecoveryPointCreatedAt
      ? {
          latestBlockingRecoveryPointCreatedAt: timestamp(
            value.latestBlockingRecoveryPointCreatedAt,
            "최신 차단 복구 지점 생성 시각",
          ),
        }
      : {}),
    providerId,
    scopeReferenceHashes,
  };
}

function uniqueHashes(values: string[], label: string): string[] {
  const normalized = values.map((value) => value.trim().toLowerCase());
  if (normalized.some((value) => !/^[0-9a-f]{64}$/u.test(value))) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return [...new Set(normalized)].sort();
}

function required(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function timestamp(value: string, label: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error(`${label}이 올바르지 않습니다.`);
  return parsed.toISOString();
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message.trim() || "알 수 없는 백업 검증 오류").slice(0, 2_000);
}
