import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";

export interface AuthenticatedPrincipal {
  authenticatedAt?: string;
  authenticationMethods?: string[];
  email?: string;
  issuer?: string;
  subject: string;
}

export interface RequestAuthenticator {
  authenticate(
    authorizationHeader: string | string[] | undefined,
  ): Promise<AuthenticatedPrincipal>;
}

export interface OidcAuthenticatorOptions {
  algorithms?: string[];
  audience: string | string[];
  issuer: string;
  jwksUrl: string;
  keyResolver?: JWTVerifyGetKey;
}

export class AuthenticationError extends Error {
  override readonly name = "AuthenticationError";
}

export class OidcAuthenticator implements RequestAuthenticator {
  private readonly algorithms: string[];
  private readonly audience: string | string[];
  private readonly issuer: string;
  private readonly keyResolver: JWTVerifyGetKey;

  constructor(options: OidcAuthenticatorOptions) {
    this.algorithms = options.algorithms ?? ["RS256", "ES256"];
    this.audience = options.audience;
    this.issuer = options.issuer;
    this.keyResolver =
      options.keyResolver ?? createRemoteJWKSet(new URL(options.jwksUrl));
  }

  async authenticate(
    authorizationHeader: string | string[] | undefined,
  ): Promise<AuthenticatedPrincipal> {
    const token = extractBearerToken(authorizationHeader);

    try {
      const result = await jwtVerify(token, this.keyResolver, {
        algorithms: this.algorithms,
        audience: this.audience,
        issuer: this.issuer,
        requiredClaims: ["exp", "sub"],
      });
      const subject = result.payload.sub?.trim();

      if (!subject) {
        throw new AuthenticationError(
          "액세스 토큰에 사용자 식별자가 없습니다.",
        );
      }

      return {
        ...(typeof result.payload.auth_time === "number"
          ? {
              authenticatedAt: new Date(
                result.payload.auth_time * 1_000,
              ).toISOString(),
            }
          : {}),
        ...(Array.isArray(result.payload.amr) &&
        result.payload.amr.every((value) => typeof value === "string")
          ? { authenticationMethods: [...result.payload.amr] as string[] }
          : {}),
        ...(typeof result.payload.email === "string"
          ? { email: result.payload.email }
          : {}),
        ...(result.payload.iss ? { issuer: result.payload.iss } : {}),
        subject,
      };
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }

      throw new AuthenticationError(
        "액세스 토큰을 검증할 수 없습니다.",
      );
    }
  }
}

export function createOidcAuthenticatorFromEnvironment(
  environment: Record<string, string | undefined>,
): OidcAuthenticator | undefined {
  const issuer = environment.OIDC_ISSUER?.trim();
  const audience = environment.OIDC_AUDIENCE?.trim();
  const jwksUrl = environment.OIDC_JWKS_URL?.trim();
  const hasOidcConfiguration = Boolean(issuer || audience || jwksUrl);

  if (!hasOidcConfiguration) {
    return undefined;
  }

  const missing = [
    !issuer ? "OIDC_ISSUER" : null,
    !audience ? "OIDC_AUDIENCE" : null,
    !jwksUrl ? "OIDC_JWKS_URL" : null,
  ].filter((name): name is string => name !== null);

  if (missing.length > 0) {
    throw new Error(`OIDC 설정이 누락되었습니다: ${missing.join(", ")}`);
  }

  if (!issuer || !audience || !jwksUrl) {
    throw new Error("OIDC 설정을 확인할 수 없습니다.");
  }

  return new OidcAuthenticator({
    audience,
    issuer,
    jwksUrl,
  });
}

export function extractBearerToken(
  authorizationHeader: string | string[] | undefined,
): string {
  if (typeof authorizationHeader !== "string") {
    throw new AuthenticationError("Bearer 액세스 토큰이 필요합니다.");
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());

  if (!match?.[1]) {
    throw new AuthenticationError("Bearer 액세스 토큰이 필요합니다.");
  }

  return match[1];
}
