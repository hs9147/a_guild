import { createHash } from "node:crypto";

import {
  BackupClient,
  ListRecoveryPointsByBackupVaultCommand,
} from "@aws-sdk/client-backup";
import { describe, expect, it } from "vitest";

import { AwsBackupRecoveryPointVerifier } from "../src/index.js";

describe("AwsBackupRecoveryPointVerifier", () => {
  it("paginates the configured vault and blocks every recovery point at or before the deletion boundary", async () => {
    const commands: ListRecoveryPointsByBackupVaultCommand[] = [];
    const client = {
      async send(command: ListRecoveryPointsByBackupVaultCommand) {
        commands.push(command);
        return command.input.NextToken
          ? {
              RecoveryPoints: [{
                CreationDate: new Date("2026-08-11T00:00:00.000Z"),
                RecoveryPointArn: "arn:aws:backup:point:boundary",
              }],
            }
          : {
              NextToken: "next",
              RecoveryPoints: [
                {
                  CreationDate: new Date("2026-08-10T00:00:00.000Z"),
                  RecoveryPointArn: "arn:aws:backup:point:old",
                },
                {
                  CreationDate: new Date("2026-08-12T00:00:00.000Z"),
                  RecoveryPointArn: "arn:aws:backup:point:new",
                },
              ],
            };
      },
    } as unknown as BackupClient;
    const verifier = new AwsBackupRecoveryPointVerifier(["production-vault"], {
      client,
      clock: { now: () => new Date("2026-08-13T00:00:00.000Z") },
    });

    const result = await verifier.verify("2026-08-11T00:00:00.000Z");

    expect(result).toMatchObject({
      blockingRecoveryPointCount: 2,
      checkedAt: "2026-08-13T00:00:00.000Z",
      latestBlockingRecoveryPointCreatedAt: "2026-08-11T00:00:00.000Z",
      providerId: "aws-backup-vault-recovery-points-v1",
    });
    expect(result.blockingRecoveryPointReferenceHashes).toEqual([
      hash("arn:aws:backup:point:boundary"),
      hash("arn:aws:backup:point:old"),
    ].sort());
    expect(JSON.stringify(result)).not.toContain("production-vault");
    expect(JSON.stringify(result)).not.toContain("arn:aws:backup");
    expect(commands).toHaveLength(2);
    expect(commands[0]?.input).toMatchObject({
      BackupVaultName: "production-vault",
      MaxResults: 1_000,
    });
  });

  it("reports verified-compatible empty evidence when no old recovery point remains", async () => {
    const client = {
      async send() { return { RecoveryPoints: [] }; },
    } as unknown as BackupClient;
    const verifier = new AwsBackupRecoveryPointVerifier(["vault"], { client });

    await expect(verifier.verify("2026-08-11T00:00:00.000Z"))
      .resolves.toMatchObject({
        blockingRecoveryPointCount: 0,
        blockingRecoveryPointReferenceHashes: [],
      });
  });
});

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
