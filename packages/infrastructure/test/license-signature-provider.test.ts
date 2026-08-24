import { createHash, createHmac } from "node:crypto";

import { DomainForbiddenError } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  canonicalLicenseSignatureWebhookJson,
  EnvironmentAndAwsRuntimeSecretResolver,
  HmacLicenseSignatureWebhookVerifier,
  HttpJsonLicenseSignatureProvider,
  SecretResolvingLicenseSignatureWebhookVerifier,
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

  it("fetches bounded completed PDF and certificate artifacts", async () => {
    const completedDocument = new TextEncoder().encode(
      "%PDF-1.7\ncompleted",
    );
    const certificate = new TextEncoder().encode('{"proof":"proof-1"}');
    let receivedBody: unknown;
    const provider = new HttpJsonLicenseSignatureProvider(
      "provider-test",
      "https://signatures.example/v1/envelopes",
      {
        completionEndpointUrl:
          "https://signatures.example/v1/envelopes/completion-artifacts",
        fetchImplementation: (async (_input, init) => {
          receivedBody = JSON.parse(String(init?.body));
          return new Response(
            JSON.stringify({
              certificate: {
                contentBase64: Buffer.from(certificate).toString("base64"),
                contentType: "application/json",
              },
              completedDocument: {
                contentBase64:
                  Buffer.from(completedDocument).toString("base64"),
                contentType: "application/pdf",
              },
            }),
            { headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
      },
    );

    await expect(
      provider.fetchCompletionArtifacts({
        completionProofId: "proof-1",
        providerEnvelopeId: "provider-envelope-1",
      }),
    ).resolves.toEqual({
      certificate: { bytes: certificate, contentType: "application/json" },
      completedDocument: {
        bytes: completedDocument,
        contentType: "application/pdf",
      },
    });
    expect(receivedBody).toEqual({
      completionProofId: "proof-1",
      providerEnvelopeId: "provider-envelope-1",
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

  it("accepts previous webhook keys and observes runtime secret rotation", async () => {
    const provider = "provider-rotation-test";
    const environment: NodeJS.ProcessEnv = {
      SIGNATURE_ACTIVE_SECRET: "a".repeat(32),
      SIGNATURE_PREVIOUS_SECRET: "b".repeat(32),
    };
    const now = new Date("2026-08-11T00:00:00.000Z");
    const resolver = new EnvironmentAndAwsRuntimeSecretResolver({
      cacheTtlMs: 0,
      environment,
    });
    const verifier = new SecretResolvingLicenseSignatureWebhookVerifier(
      provider,
      { reference: "env:SIGNATURE_ACTIVE_SECRET" },
      [{ reference: "env:SIGNATURE_PREVIOUS_SECRET" }],
      resolver,
      { clock: { now: () => now } },
    );
    const payload = { eventId: "rotation-event", status: "sent" };
    const timestamp = String(Math.floor(now.getTime() / 1_000));
    const signature = (secret: string) =>
      createHmac("sha256", secret)
        .update(
          `${timestamp}.${canonicalLicenseSignatureWebhookJson(payload)}`,
        )
        .digest("hex");

    await expect(
      verifier.verify({
        payload,
        provider,
        signature: `sha256=${signature(environment.SIGNATURE_PREVIOUS_SECRET!)}`,
        timestamp,
      }),
    ).resolves.toMatchObject({ payloadSha256: expect.any(String) });

    environment.SIGNATURE_ACTIVE_SECRET = "c".repeat(32);
    await expect(
      verifier.verify({
        payload,
        provider,
        signature: `sha256=${signature(environment.SIGNATURE_ACTIVE_SECRET)}`,
        timestamp,
      }),
    ).resolves.toMatchObject({ payloadSha256: expect.any(String) });
  });

  it("resolves the provider bearer token at request time", async () => {
    const documentBytes = new TextEncoder().encode("source");
    let token = "provider-token-v1";
    const headers: string[] = [];
    const provider = new HttpJsonLicenseSignatureProvider(
      "provider-test",
      "https://signatures.example/v1/envelopes",
      {
        authTokenResolver: async () => token,
        fetchImplementation: (async (_input, init) => {
          headers.push(new Headers(init?.headers).get("authorization") ?? "");
          return new Response(
            JSON.stringify({
              providerEnvelopeId: `provider-envelope-${headers.length}`,
              status: "sent",
            }),
            { headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
      },
    );
    const input = {
      clientEnvelopeId: "client-envelope-rotation",
      documentBytes,
      documentFileName: "license.pdf",
      documentSha256: createHash("sha256")
        .update(documentBytes)
        .digest("hex"),
      idempotencyKey: "client-envelope-rotation",
      licenseDocumentId: "document-rotation",
      licenseId: "license-rotation",
      licenseRevisionNumber: 1,
      signerEmail: "signer@example.com",
      signerName: "서명자",
      workspaceId: "workspace-rotation",
    };

    await provider.createEnvelope(input);
    token = "provider-token-v2";
    await provider.createEnvelope(input);

    expect(headers).toEqual([
      "Bearer provider-token-v1",
      "Bearer provider-token-v2",
    ]);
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
