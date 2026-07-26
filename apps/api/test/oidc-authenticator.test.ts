import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";
import { describe, expect, it } from "vitest";

import {
  AuthenticationError,
  OidcAuthenticator,
} from "../src/auth/oidc-authenticator.js";

describe("OidcAuthenticator", () => {
  it("verifies signature, issuer, audience and subject", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const publicJwk = await exportJWK(publicKey);
    const keyResolver = createLocalJWKSet({
      keys: [{ ...publicJwk, alg: "RS256", kid: "test-key" }],
    });
    const authenticator = new OidcAuthenticator({
      audience: "artist-guild-api",
      issuer: "https://identity.example.test/",
      jwksUrl: "https://identity.example.test/jwks.json",
      keyResolver,
    });
    const token = await new SignJWT({
      email: "artist@example.test",
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://identity.example.test/")
      .setAudience("artist-guild-api")
      .setSubject("artist-subject")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);

    await expect(
      authenticator.authenticate(`Bearer ${token}`),
    ).resolves.toEqual({
      email: "artist@example.test",
      issuer: "https://identity.example.test/",
      subject: "artist-subject",
    });
  });

  it("rejects a token for another audience", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const publicJwk = await exportJWK(publicKey);
    const authenticator = new OidcAuthenticator({
      audience: "artist-guild-api",
      issuer: "https://identity.example.test/",
      jwksUrl: "https://identity.example.test/jwks.json",
      keyResolver: createLocalJWKSet({
        keys: [{ ...publicJwk, alg: "RS256", kid: "test-key" }],
      }),
    });
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://identity.example.test/")
      .setAudience("another-api")
      .setSubject("artist-subject")
      .setExpirationTime("5m")
      .sign(privateKey);

    await expect(
      authenticator.authenticate(`Bearer ${token}`),
    ).rejects.toBeInstanceOf(AuthenticationError);
  });
});
