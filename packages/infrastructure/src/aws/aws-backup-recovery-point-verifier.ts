import { createHash } from "node:crypto";

import {
  BackupClient,
  ListRecoveryPointsByBackupVaultCommand,
  type RecoveryPointByBackupVault,
} from "@aws-sdk/client-backup";
import type {
  BackupRecoveryPointVerification,
  BackupRecoveryPointVerifier,
} from "@artist-guild/domain";

export interface AwsBackupRecoveryPointVerifierOptions {
  client?: BackupClient;
  clock?: { now(): Date };
  endpoint?: string;
  region?: string;
  resourceArns?: string[];
}

export class AwsBackupRecoveryPointVerifier
  implements BackupRecoveryPointVerifier
{
  readonly providerId = "aws-backup-vault-recovery-points-v1";
  private readonly client: BackupClient;
  private readonly clock: { now(): Date };
  private readonly resourceArns: string[];
  private readonly vaultNames: string[];

  constructor(
    vaultNames: string[],
    options: AwsBackupRecoveryPointVerifierOptions = {},
  ) {
    this.vaultNames = uniqueRequired(vaultNames, "AWS Backup vault", 50);
    this.resourceArns = uniqueOptional(
      options.resourceArns ?? [],
      "AWS Backup resource ARN",
      2_048,
    );
    this.clock = options.clock ?? { now: () => new Date() };
    this.client = options.client ?? new BackupClient({
      ...(options.endpoint ? { endpoint: options.endpoint } : {}),
      ...(options.region ? { region: options.region } : {}),
    });
  }

  async verify(boundaryAt: string): Promise<BackupRecoveryPointVerification> {
    const boundary = new Date(boundaryAt);
    if (Number.isNaN(boundary.getTime())) {
      throw new Error("백업 파기 경계 시각이 올바르지 않습니다.");
    }
    const scopes: Array<{ resourceArn?: string; vaultName: string }> =
      this.vaultNames.flatMap((vaultName) =>
      this.resourceArns.length > 0
        ? this.resourceArns.map((resourceArn) => ({ resourceArn, vaultName }))
        : [{ vaultName }],
      );
    const blockers = new Map<string, Date>();
    for (const scope of scopes) {
      let nextToken: string | undefined;
      do {
        const response = await this.client.send(
          new ListRecoveryPointsByBackupVaultCommand({
            BackupVaultName: scope.vaultName,
            MaxResults: 1_000,
            ...(scope.resourceArn ? { ByResourceArn: scope.resourceArn } : {}),
            ...(nextToken ? { NextToken: nextToken } : {}),
          }),
        );
        for (const point of response.RecoveryPoints ?? []) {
          const normalized = blockingRecoveryPoint(point, boundary);
          if (normalized) blockers.set(normalized.arn, normalized.createdAt);
        }
        nextToken = response.NextToken;
      } while (nextToken);
    }
    const orderedBlockers = [...blockers.entries()].sort(
      ([left], [right]) => left.localeCompare(right),
    );
    const latest = [...blockers.values()].sort(
      (left, right) => right.getTime() - left.getTime(),
    )[0];
    return {
      blockingRecoveryPointCount: orderedBlockers.length,
      blockingRecoveryPointReferenceHashes: orderedBlockers.map(([arn]) =>
        sha256(arn),
      ),
      checkedAt: this.clock.now().toISOString(),
      ...(latest
        ? { latestBlockingRecoveryPointCreatedAt: latest.toISOString() }
        : {}),
      providerId: this.providerId,
      scopeReferenceHashes: scopes
        .map((scope) =>
          sha256(`${scope.vaultName}\u0000${scope.resourceArn ?? "*"}`),
        )
        .sort(),
    };
  }
}

function blockingRecoveryPoint(
  point: RecoveryPointByBackupVault,
  boundary: Date,
): { arn: string; createdAt: Date } | null {
  if (!point.CreationDate) {
    throw new Error("AWS Backup 복구 지점 생성 시각이 없습니다.");
  }
  if (!point.RecoveryPointArn?.trim()) {
    throw new Error("AWS Backup 복구 지점 ARN이 없습니다.");
  }
  const createdAt = new Date(point.CreationDate);
  if (Number.isNaN(createdAt.getTime())) {
    throw new Error("AWS Backup 복구 지점 생성 시각이 올바르지 않습니다.");
  }
  return createdAt <= boundary
    ? { arn: point.RecoveryPointArn.trim(), createdAt }
    : null;
}

function uniqueRequired(
  values: string[],
  label: string,
  maximum: number,
): string[] {
  const normalized = uniqueOptional(values, label, maximum);
  if (normalized.length === 0) throw new Error(`${label} 구성이 필요합니다.`);
  return normalized;
}

function uniqueOptional(
  values: string[],
  label: string,
  maximum: number,
): string[] {
  const normalized = values.map((value) => value.trim());
  if (normalized.some((value) => !value || value.length > maximum)) {
    throw new Error(`${label} 구성이 올바르지 않습니다.`);
  }
  return [...new Set(normalized)].sort();
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
