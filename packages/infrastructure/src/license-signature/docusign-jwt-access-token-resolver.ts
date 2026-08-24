import {
  createPrivateKey,
  sign,
  type KeyObject,
} from "node:crypto";

import { LicenseSignatureProviderError } from "@artist-guild/domain";

export interface DocuSignJwtAccessTokenResolverOptions {
  assertionLifetimeSeconds?: number;
  clock?: { now(): Date };
  fetchImplementation?: typeof fetch;
  maximumResponseBytes?: number;
  refreshLeewaySeconds?: number;
  requireHttps?: boolean;
  scopes?: readonly string[];
  timeoutMs?: number;
}

interface CachedToken {
  accessToken: string;
  refreshAtMs: number;
}

/**
 * Exchanges an RS256 JWT user assertion for a short-lived DocuSign token.
 * The RSA private key is resolved only when a token refresh is necessary.
 */
export class DocuSignJwtAccessTokenResolver {
  private readonly assertionLifetimeSeconds: number;
  private cached: CachedToken | undefined;
  private readonly clock: { now(): Date };
  private readonly fetchImplementation: typeof fetch;
  private inFlight: Promise<string> | undefined;
  private readonly integrationKey: string;
  private readonly maximumResponseBytes: number;
  private readonly oauthAudience: string;
  private readonly oauthTokenUrl: URL;
  private readonly refreshLeewaySeconds: number;
  private readonly scope: string;
  private readonly timeoutMs: number;
  private readonly userId: string;

  constructor(
    integrationKey: string,
    userId: string,
    oauthBaseUrl: string,
    private readonly privateKeyResolver: () => Promise<string | Uint8Array>,
    options: DocuSignJwtAccessTokenResolverOptions = {},
  ) {
    this.integrationKey = requiredText(
      integrationKey,
      200,
      "DocuSign integration key",
    );
    this.userId = requiredText(userId, 200, "DocuSign impersonated user ID");
    const baseUrl = oauthUrl(oauthBaseUrl, options.requireHttps);
    this.oauthAudience = baseUrl.host;
    this.oauthTokenUrl = new URL("/oauth/token", baseUrl);
    this.assertionLifetimeSeconds = integerInRange(
      options.assertionLifetimeSeconds ?? 3_600,
      60,
      3_600,
      "DocuSign JWT assertion lifetime",
    );
    this.clock = options.clock ?? { now: () => new Date() };
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.maximumResponseBytes = integerInRange(
      options.maximumResponseBytes ?? 64 * 1024,
      1,
      1024 * 1024,
      "DocuSign OAuth 응답 최대 크기",
    );
    this.refreshLeewaySeconds = integerInRange(
      options.refreshLeewaySeconds ?? 300,
      1,
      3_599,
      "DocuSign token 갱신 여유",
    );
    const scopes = options.scopes ?? ["signature", "impersonation"];
    if (scopes.length < 1 || scopes.length > 20) {
      throw new Error("DocuSign OAuth scope 구성이 올바르지 않습니다.");
    }
    this.scope = [...new Set(scopes.map(scope))].sort().join(" ");
    this.timeoutMs = integerInRange(
      options.timeoutMs ?? 15_000,
      100,
      120_000,
      "DocuSign OAuth timeout",
    );
  }

  async resolve(): Promise<string> {
    const nowMs = this.clock.now().getTime();
    if (this.cached && nowMs < this.cached.refreshAtMs) {
      return this.cached.accessToken;
    }
    this.inFlight ??= this.refresh().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async refresh(): Promise<string> {
    let privateKey: KeyObject;
    try {
      const resolved = await this.privateKeyResolver();
      const bytes =
        typeof resolved === "string"
          ? Buffer.from(resolved.trim(), "utf8")
          : Buffer.from(resolved);
      if (bytes.byteLength < 256 || bytes.byteLength > 64 * 1024) {
        throw new Error("private key size invalid");
      }
      privateKey = createPrivateKey(bytes);
      if (privateKey.asymmetricKeyType !== "rsa") {
        throw new Error("private key type invalid");
      }
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        "DocuSign JWT private key를 확인할 수 없습니다.",
        { cause: error },
      );
    }

    const nowSeconds = Math.floor(this.clock.now().getTime() / 1_000);
    const issuedAt = nowSeconds - 30;
    const assertion = jwt(
      {
        aud: this.oauthAudience,
        exp: issuedAt + this.assertionLifetimeSeconds,
        iat: issuedAt,
        iss: this.integrationKey,
        scope: this.scope,
        sub: this.userId,
      },
      privateKey,
    );
    const form = new URLSearchParams({
      assertion,
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    });
    let response: Response;
    try {
      response = await this.fetchImplementation(this.oauthTokenUrl, {
        body: form.toString(),
        headers: {
          accept: "application/json",
          "cache-control": "no-store",
          "content-type": "application/x-www-form-urlencoded",
          pragma: "no-cache",
        },
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        "DocuSign OAuth token endpoint를 호출할 수 없습니다.",
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        `DocuSign OAuth token 요청이 거부됐습니다(${response.status}).`,
      );
    }
    let body: Record<string, unknown>;
    try {
      const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
      if (!contentType.includes("application/json") && !contentType.includes("+json")) {
        throw new Error("OAuth response content type invalid");
      }
      const parsed: unknown = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await boundedBody(response, this.maximumResponseBytes),
        ),
      );
      if (!isRecord(parsed)) throw new Error("OAuth response object missing");
      body = parsed;
    } catch (error) {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        "DocuSign OAuth token 응답 계약이 올바르지 않습니다.",
        { cause: error },
      );
    }
    const accessToken = requiredText(
      body.access_token,
      64 * 1024,
      "DocuSign access token",
    );
    if (body.token_type !== undefined && body.token_type !== "Bearer") {
      throw new LicenseSignatureProviderError(
        "signature_provider_auth_unavailable",
        "DocuSign OAuth token type이 올바르지 않습니다.",
      );
    }
    const expiresIn = integerInRange(
      body.expires_in,
      60,
      86_400,
      "DocuSign access token lifetime",
    );
    const refreshAfterSeconds = Math.max(
      1,
      expiresIn - Math.min(this.refreshLeewaySeconds, expiresIn - 1),
    );
    this.cached = {
      accessToken,
      refreshAtMs: this.clock.now().getTime() + refreshAfterSeconds * 1_000,
    };
    return accessToken;
  }
}

function jwt(payload: Record<string, unknown>, privateKey: KeyObject): string {
  const header = base64Url(
    Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" }), "utf8"),
  );
  const claims = base64Url(Buffer.from(JSON.stringify(payload), "utf8"));
  const signingInput = `${header}.${claims}`;
  const signature = sign("RSA-SHA256", Buffer.from(signingInput, "ascii"), privateKey);
  return `${signingInput}.${base64Url(signature)}`;
}

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

async function boundedBody(response: Response, maximumBytes: number) {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new Error("OAuth response too large");
  }
  if (!response.body) throw new Error("OAuth response body missing");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        throw new Error("OAuth response too large");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function oauthUrl(value: string, requireHttps: boolean | undefined): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DocuSign OAuth base URL이 올바르지 않습니다.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw new Error(
      "DocuSign OAuth base URL은 path·인증 정보·query·fragment가 없는 HTTP(S) origin이어야 합니다.",
    );
  }
  if (requireHttps && url.protocol !== "https:") {
    throw new Error("운영 DocuSign OAuth base URL은 HTTPS여야 합니다.");
  }
  return url;
}

function scope(value: string): string {
  const normalized = value.trim();
  if (!/^[a-z][a-z0-9._:-]{0,99}$/u.test(normalized)) {
    throw new Error("DocuSign OAuth scope가 올바르지 않습니다.");
  }
  return normalized;
}

function requiredText(value: unknown, maximum: number, label: string): string {
  if (typeof value !== "string") throw new Error(`${label}가 없습니다.`);
  const normalized = value.trim();
  if (
    !normalized ||
    Buffer.byteLength(normalized, "utf8") > maximum ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function integerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
