import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { describe, expect, it } from "vitest";

import {
  EnvironmentAndAwsRuntimeSecretResolver,
  RuntimeSecretResolutionError,
} from "../src/index.js";

describe("EnvironmentAndAwsRuntimeSecretResolver", () => {
  it("resolves allowlisted environment references without exposing names as values", async () => {
    const resolver = new EnvironmentAndAwsRuntimeSecretResolver({
      cacheTtlMs: 0,
      environment: { PROVIDER_TOKEN: " secret-value " },
    });

    await expect(resolver.resolve("env:PROVIDER_TOKEN")).resolves.toBe(
      "secret-value",
    );
    await expect(resolver.resolve("env:missing")).rejects.toBeInstanceOf(
      RuntimeSecretResolutionError,
    );
  });

  it("resolves an AWS Secrets Manager JSON field and caches it for the TTL", async () => {
    let calls = 0;
    let now = 1_000;
    const client = {
      send: async (command: GetSecretValueCommand) => {
        expect(command).toBeInstanceOf(GetSecretValueCommand);
        expect(command.input.SecretId).toBe("artist-guild/signature");
        calls += 1;
        return {
          SecretString: JSON.stringify({ token: `token-${calls}` }),
        };
      },
    } as unknown as SecretsManagerClient;
    const resolver = new EnvironmentAndAwsRuntimeSecretResolver({
      cacheTtlMs: 100,
      client,
      now: () => now,
    });
    const reference =
      "aws-secrets-manager:artist-guild/signature#token";

    await expect(resolver.resolve(reference)).resolves.toBe("token-1");
    await expect(resolver.resolve(reference)).resolves.toBe("token-1");
    now += 101;
    await expect(resolver.resolve(reference)).resolves.toBe("token-2");
    expect(calls).toBe(2);
  });
});
