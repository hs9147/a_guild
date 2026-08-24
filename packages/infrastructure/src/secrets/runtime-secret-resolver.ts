import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";

export interface RuntimeSecretResolver {
  resolve(reference: string): Promise<string>;
}

export class RuntimeSecretResolutionError extends Error {
  override readonly name = "RuntimeSecretResolutionError";

  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export interface EnvironmentAndAwsRuntimeSecretResolverOptions {
  cacheTtlMs?: number;
  client?: SecretsManagerClient;
  endpoint?: string;
  environment?: NodeJS.ProcessEnv;
  now?: () => number;
  region?: string;
}

interface CachedSecret {
  expiresAt: number;
  value: string;
}

export class EnvironmentAndAwsRuntimeSecretResolver
  implements RuntimeSecretResolver
{
  private readonly cache = new Map<string, CachedSecret>();
  private readonly cacheTtlMs: number;
  private readonly client: SecretsManagerClient;
  private readonly environment: NodeJS.ProcessEnv;
  private readonly now: () => number;

  constructor(
    options: EnvironmentAndAwsRuntimeSecretResolverOptions = {},
  ) {
    this.cacheTtlMs = options.cacheTtlMs ?? 30_000;
    if (
      !Number.isSafeInteger(this.cacheTtlMs) ||
      this.cacheTtlMs < 0 ||
      this.cacheTtlMs > 5 * 60_000
    ) {
      throw new Error("runtime secret cache TTL이 올바르지 않습니다.");
    }
    this.environment = options.environment ?? process.env;
    this.now = options.now ?? Date.now;
    this.client =
      options.client ??
      new SecretsManagerClient({
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...(options.region ? { region: options.region } : {}),
      });
  }

  async resolve(reference: string): Promise<string> {
    const normalized = normalizedReference(reference);
    const cached = this.cache.get(normalized);
    if (cached && cached.expiresAt > this.now()) return cached.value;

    const environmentMatch = /^env:([A-Z][A-Z0-9_]{0,127})$/u.exec(
      normalized,
    );
    let value: string;
    if (environmentMatch?.[1]) {
      value = requiredSecret(this.environment[environmentMatch[1]]);
    } else {
      const awsMatch = /^aws-secrets-manager:([^#]+)(?:#([A-Za-z0-9_.-]{1,128}))?$/u.exec(
        normalized,
      );
      if (!awsMatch?.[1]) {
        throw new RuntimeSecretResolutionError(
          "secret_reference_unsupported",
          "지원하지 않는 runtime secret 참조입니다.",
        );
      }
      value = await this.resolveAwsSecret(awsMatch[1], awsMatch[2]);
    }
    this.cache.set(normalized, {
      expiresAt: this.now() + this.cacheTtlMs,
      value,
    });
    return value;
  }

  private async resolveAwsSecret(
    secretId: string,
    jsonField: string | undefined,
  ): Promise<string> {
    try {
      const response = await this.client.send(
        new GetSecretValueCommand({ SecretId: secretId }),
      );
      const raw = response.SecretString
        ? response.SecretString
        : response.SecretBinary
          ? Buffer.from(response.SecretBinary).toString("utf8")
          : undefined;
      if (!jsonField) return requiredSecret(raw);
      const parsed = JSON.parse(raw ?? "") as unknown;
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed) ||
        typeof (parsed as Record<string, unknown>)[jsonField] !== "string"
      ) {
        throw new Error("secret JSON field missing");
      }
      return requiredSecret(
        (parsed as Record<string, string>)[jsonField],
      );
    } catch (error) {
      if (error instanceof RuntimeSecretResolutionError) throw error;
      throw new RuntimeSecretResolutionError(
        "secret_unavailable",
        "runtime secret을 확인할 수 없습니다.",
        { cause: error },
      );
    }
  }
}

function normalizedReference(value: string): string {
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > 500 ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new RuntimeSecretResolutionError(
      "secret_reference_invalid",
      "runtime secret 참조가 올바르지 않습니다.",
    );
  }
  return normalized;
}

function requiredSecret(value: string | undefined): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new RuntimeSecretResolutionError(
      "secret_unavailable",
      "runtime secret을 확인할 수 없습니다.",
    );
  }
  return normalized;
}
