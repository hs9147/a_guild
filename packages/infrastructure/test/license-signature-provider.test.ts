import { createHash, createHmac } from "node:crypto";

import { DomainForbiddenError } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  canonicalLicenseSignatureWebhookJson,
  HmacLicenseSignatureWebhookVerifier,
  HttpJsonLicenseSignatureProvider,
} from "../src/index.js";

describe("license signature provider infrastructure", () => {
  it("submits an integrity-checked PDF with a stable idempotency key", async () => {
    const documentBytes = new TextEncoder().encode("signed license source");
    let receivedBody: Record<string, unknown> | undefined;
    let receivedHeaders: Headers | undefined;
    const provider = new HttpJsonLicenseSignatureProvider(
      "provider-test",
      "https://signatures.example/v1/envelopes",
      {
        authToken: "provider-token",
        fetchImplementation: (async (_input, init) => {
          receivedBody = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          receivedHeaders = new Headers(init?.headers);
          return new Response(
            JSON.stringify({
              providerEnvelopeId: "provider-envelope-1",
              status: "sent",
            }),
            { headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
      },
    );

    const result = await provider.createEnvelope({
      clientEnvelopeId: "client-envelope-1",
      documentBytes,
      documentFileName: "license.pdf",
      documentSha256: createHash("sha256")
        .update(documentBytes)
        .digest("hex"),
      idempotencyKey: "client-envelope-1",
      licenseDocumentId: "document-1",
      licenseId: "license-1",
      licenseRevisionNumber: 1,
      signerEmail: "signer@example.com",
      signerName: "서명자",
      workspaceId: "workspace-1",
    });

    expect(result).toEqual({
      providerEnvelopeId: "provider-envelope-1",
      status: "sent",
    });
    expect(receivedHeaders?.get("authorization")).toBe(
      "Bearer provider-token",
    );
    expect(receivedHeaders?.get("idempotency-key")).toBe(
      "client-envelope-1",
    );
    expect(receivedBody).toMatchObject({
      clientEnvelopeId: "client-envelope-1",
      document: {
        contentBase64: Buffer.from(documentBytes).toString("base64"),
      },
      workspaceId: "workspace-1",
    });
  });

  it("verifies canonical payload signatures and rejects replayed timestamps", async () => {
    const provider = "provider-test";
    const secret = "license-signature-test-secret-at-least-32-bytes";
    const now = new Date("2026-08-11T00:00:00.000Z");
    const verifier = new HmacLicenseSignatureWebhookVerifier(
      provider,
      secret,
      { clock: { now: () => now }, maximumAgeSeconds: 300 },
    );
    const payload = {
      eventId: "event-1",
      nested: { z: 1, a: true },
      status: "completed",
    };
    const timestamp = String(Math.floor(now.getTime() / 1_000));
    const signature = createHmac("sha256", secret)
      .update(
        `${timestamp}.${canonicalLicenseSignatureWebhookJson(payload)}`,
      )
      .digest("hex");

    await expect(
      verifier.verify({
        payload,
        provider,
        signature: `sha256=${signature}`,
        timestamp,
      }),
    ).resolves.toEqual({
      payloadSha256: createHash("sha256")
        .update(canonicalLicenseSignatureWebhookJson(payload))
        .digest("hex"),
    });
    await expect(
      verifier.verify({
        payload,
        provider,
        signature: `sha256=${signature}`,
        timestamp: String(Number(timestamp) - 301),
      }),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
  });

  it("rejects provider endpoints that could leak query secrets", () => {
    expect(
      () =>
        new HttpJsonLicenseSignatureProvider(
          "provider-test",
          "https://signatures.example/v1/envelopes?token=secret",
        ),
    ).toThrow("query");
  });
});
