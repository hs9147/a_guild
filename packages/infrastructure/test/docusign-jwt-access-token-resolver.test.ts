import {
  generateKeyPairSync,
  verify,
} from "node:crypto";

import { LicenseSignatureProviderError } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import { DocuSignJwtAccessTokenResolver } from "../src/index.js";

const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privateKeyPem = keyPair.privateKey.export({
  format: "pem",
  type: "pkcs8",
}).toString();

describe("DocuSign JWT access token resolver", () => {
  it("signs the official JWT grant claims with RS256 and exchanges the assertion", async () => {
    const now = new Date("2026-08-24T04:00:00.000Z");
    let requestUrl = "";
    let requestHeaders: Headers | undefined;
    let assertion = "";
    const resolver = new DocuSignJwtAccessTokenResolver(
      "integration-key-1",
      "user-guid-1",
      "https://account-d.docusign.com",
      async () => privateKeyPem,
      {
        clock: { now: () => now },
        fetchImplementation: (async (input, init) => {
          requestUrl = String(input);
          requestHeaders = new Headers(init?.headers);
          const form = new URLSearchParams(String(init?.body));
          assertion = form.get("assertion") ?? "";
          expect(form.get("grant_type")).toBe(
            "urn:ietf:params:oauth:grant-type:jwt-bearer",
          );
          return new Response(
            JSON.stringify({
              access_token: "short-lived-token-1",
              expires_in: 3600,
              token_type: "Bearer",
            }),
            { headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
      },
    );

    await expect(resolver.resolve()).resolves.toBe("short-lived-token-1");
    expect(requestUrl).toBe(
      "https://account-d.docusign.com/oauth/token",
    );
    expect(requestHeaders?.get("cache-control")).toBe("no-store");
    const [encodedHeader, encodedClaims, encodedSignature] = assertion.split(".");
    expect(JSON.parse(Buffer.from(encodedHeader!, "base64url").toString())).toEqual({
      alg: "RS256",
      typ: "JWT",
    });
    expect(JSON.parse(Buffer.from(encodedClaims!, "base64url").toString())).toEqual({
      aud: "account-d.docusign.com",
      exp: Math.floor(now.getTime() / 1000) + 3570,
      iat: Math.floor(now.getTime() / 1000) - 30,
      iss: "integration-key-1",
      scope: "impersonation signature",
      sub: "user-guid-1",
    });
    expect(
      verify(
        "RSA-SHA256",
        Buffer.from(`${encodedHeader}.${encodedClaims}`, "ascii"),
        keyPair.publicKey,
        Buffer.from(encodedSignature!, "base64url"),
      ),
    ).toBe(true);
  });

  it("caches tokens with refresh leeway and collapses concurrent refreshes", async () => {
    let nowMs = new Date("2026-08-24T04:00:00.000Z").getTime();
    let calls = 0;
    const resolver = new DocuSignJwtAccessTokenResolver(
      "integration-key-1",
      "user-guid-1",
      "https://account-d.docusign.com",
      async () => privateKeyPem,
      {
        clock: { now: () => new Date(nowMs) },
        fetchImplementation: (async () => {
          calls += 1;
          await Promise.resolve();
          return new Response(
            JSON.stringify({
              access_token: `short-lived-token-${calls}`,
              expires_in: 600,
              token_type: "Bearer",
            }),
            { headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
        refreshLeewaySeconds: 60,
      },
    );

    await expect(
      Promise.all([resolver.resolve(), resolver.resolve(), resolver.resolve()]),
    ).resolves.toEqual([
      "short-lived-token-1",
      "short-lived-token-1",
      "short-lived-token-1",
    ]);
    expect(calls).toBe(1);
    nowMs += 539_000;
    await expect(resolver.resolve()).resolves.toBe("short-lived-token-1");
    nowMs += 2_000;
    await expect(resolver.resolve()).resolves.toBe("short-lived-token-2");
    expect(calls).toBe(2);
  });

  it("fails closed on invalid keys and OAuth error responses", async () => {
    const invalidKey = new DocuSignJwtAccessTokenResolver(
      "integration-key-1",
      "user-guid-1",
      "https://account-d.docusign.com",
      async () => "not-a-private-key",
    );
    await expect(invalidKey.resolve()).rejects.toMatchObject({
      code: "signature_provider_auth_unavailable",
    });

    const rejected = new DocuSignJwtAccessTokenResolver(
      "integration-key-1",
      "user-guid-1",
      "https://account-d.docusign.com",
      async () => privateKeyPem,
      {
        fetchImplementation: (async () =>
          new Response('{"error":"consent_required","secret":"hidden"}', {
            headers: { "content-type": "application/json" },
            status: 400,
          })) as typeof fetch,
      },
    );
    await expect(rejected.resolve()).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof LicenseSignatureProviderError &&
        !error.message.includes("hidden") &&
        !error.message.includes("consent_required")
      );
    });
  });
});
