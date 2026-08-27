import { decodeJwt, type JWTVerifyGetKey } from "jose";

import {
  AuthenticationError,
  OidcAuthenticator,
  extractBearerToken,
  type AuthenticatedPrincipal,
  type RequestAuthenticator,
} from "./oidc-authenticator.js";

export interface TrustedIssuer {
  audience: string;
  issuer: string;
  jwksUrl: string;
  /** 열쇠고리를 직접 준다. 원격 JWKS를 부르지 않는 자리(시험)에서 쓴다. */
  keyResolver?: JWTVerifyGetKey;
}

/**
 * 발급자가 **여럿**인 문.
 *
 * `OidcAuthenticator` 하나는 발급자 하나에 매인다. A2A 표면에 그것을 하나 더
 * 붙여도 지금은 돌지만, **에이전트가 늘 때마다 또 붙이게 된다** — 계열이 실제로
 * 그 방향으로 자라고 있어 표로 두는 편이 같은 값에 모양이 낫다.
 *
 * 고르는 근거는 토큰의 `iss`인데, **고를 때는 아직 검증하지 않은 값이다.**
 * 그래도 안전한 이유는 고른 뒤에 그 발급자의 JWKS로 서명을 다시 검증하고
 * `iss`·`aud`를 그 자리에서 대조하기 때문이다 — `iss`를 속여도 **그 발급자의
 * 키로 서명된 토큰이 없으면 통과하지 못한다.** 여기서 `iss`는 «어느 열쇠고리를
 * 볼 것인가»만 고르고, 판정은 하지 않는다.
 */
export class TrustedIssuerRegistry implements RequestAuthenticator {
  private readonly byIssuer: Map<string, OidcAuthenticator>;

  constructor(issuers: readonly TrustedIssuer[]) {
    if (issuers.length === 0) {
      throw new Error("신뢰 발급자가 하나도 없습니다.");
    }
    this.byIssuer = new Map(
      issuers.map((entry) => [
        entry.issuer,
        new OidcAuthenticator({
          audience: entry.audience,
          issuer: entry.issuer,
          jwksUrl: entry.jwksUrl,
          ...(entry.keyResolver ? { keyResolver: entry.keyResolver } : {}),
        }),
      ]),
    );
  }

  async authenticate(
    authorizationHeader: string | string[] | undefined,
  ): Promise<AuthenticatedPrincipal> {
    const token = extractBearerToken(authorizationHeader);

    let issuer: string | undefined;
    try {
      issuer = decodeJwt(token).iss;
    } catch {
      throw new AuthenticationError("액세스 토큰을 해석할 수 없습니다.");
    }

    const authenticator = issuer ? this.byIssuer.get(issuer) : undefined;

    if (!authenticator) {
      // **어느 발급자를 신뢰하는지 알려주지 않는다.** 목록이 곧 계열 지도다.
      throw new AuthenticationError("신뢰하지 않는 발급자입니다.");
    }

    return authenticator.authenticate(authorizationHeader);
  }
}

/**
 * `A2A_TRUSTED_ISSUERS_JSON` — `[{ issuer, audience, jwksUrl }, …]`.
 *
 * **없으면 없는 것이다.** A2A 표면을 열지 않은 배포가 정상이고, 그때는
 * `/a2a`가 통째로 서지 않는다 — 반쯤 열린 문을 만들지 않는다.
 */
export function createTrustedIssuerRegistryFromEnvironment(
  environment: Record<string, string | undefined>,
): TrustedIssuerRegistry | undefined {
  const raw = environment.A2A_TRUSTED_ISSUERS_JSON?.trim();
  if (!raw) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("A2A_TRUSTED_ISSUERS_JSON을 해석할 수 없습니다.");
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(
      "A2A_TRUSTED_ISSUERS_JSON은 비어 있지 않은 배열이어야 합니다.",
    );
  }

  return new TrustedIssuerRegistry(
    parsed.map((entry, index) => {
      const value = entry as Partial<TrustedIssuer>;
      const audience = value.audience?.trim();
      const issuer = value.issuer?.trim();
      const jwksUrl = value.jwksUrl?.trim();
      if (!audience || !issuer || !jwksUrl) {
        throw new Error(
          `A2A_TRUSTED_ISSUERS_JSON[${index}]에 issuer, audience, jwksUrl이 모두 필요합니다.`,
        );
      }
      return { audience, issuer, jwksUrl };
    }),
  );
}
