import { createHash, createHmac } from "node:crypto";

import {
  DomainForbiddenError,
  DomainValidationError,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  DocuSignLicenseSignatureProvider,
  DocuSignLicenseSignatureWebhookVerifier,
} from "../src/index.js";
import { PDFDocument } from "pdf-lib";

const ACCESS_TOKEN = "docusign-access-token";
const ACCOUNT_ID = "account-123";
const PROVIDER_ID = "docusign";
const SECRET = "docusign-connect-test-secret-at-least-32-bytes";

describe("DocuSign license signature adapter", () => {
  it("creates a sent envelope with transaction fencing, signer tab, and ledger fields", async () => {
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage([595.28, 841.89]);
    const pdf = await sourcePdf.save({ useObjectStreams: false });
    let requestUrl: URL | undefined;
    let requestBody: Record<string, unknown> | undefined;
    let requestHeaders: Headers | undefined;
    const provider = new DocuSignLicenseSignatureProvider(
      PROVIDER_ID,
      ACCOUNT_ID,
      "https://demo.docusign.net/restapi",
      {
        accessToken: ACCESS_TOKEN,
        fetchImplementation: (async (input, init) => {
          requestUrl = new URL(String(input));
          requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          requestHeaders = new Headers(init?.headers);
          return new Response(
            JSON.stringify({ envelopeId: "provider-envelope-1", status: "sent" }),
            { headers: { "content-type": "application/json" } },
          );
        }) as typeof fetch,
      },
    );

    await expect(
      provider.createEnvelope({
        clientEnvelopeId: "license-signature-client-1",
        documentBytes: pdf,
        documentFileName: "license.pdf",
        documentSha256: createHash("sha256").update(pdf).digest("hex"),
        idempotencyKey: "license-signature-client-1",
        licenseDocumentId: "document-1",
        licenseId: "license-1",
        licenseRevisionNumber: 2,
        signerEmail: "SIGNER@example.com",
        signerName: "서명자",
        workspaceId: "workspace-1",
      }),
    ).resolves.toEqual({
      providerEnvelopeId: "provider-envelope-1",
      status: "sent",
    });

    expect(requestUrl?.toString()).toBe(
      "https://demo.docusign.net/restapi/v2.1/accounts/account-123/envelopes",
    );
    expect(requestHeaders?.get("authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(requestBody).toMatchObject({
      customFields: {
        textCustomFields: [
          { name: "artist_guild_envelope_id", value: "license-signature-client-1" },
          { name: "artist_guild_workspace_id", value: "workspace-1" },
        ],
      },
      documents: [{ documentBase64: Buffer.from(pdf).toString("base64") }],
      recipients: {
        signers: [
          {
            email: "signer@example.com",
            tabs: {
              signHereTabs: [
                {
                  documentId: "1",
                  pageNumber: "1",
                  xPosition: "160",
                  yPosition: "749",
                },
              ],
            },
          },
        ],
      },
      status: "sent",
      transactionId: "license-signature-client-1",
    });
  });

  it("downloads separate bounded completed document and certificate PDFs", async () => {
    const completed = new TextEncoder().encode("%PDF-1.7\ncompleted");
    const certificate = new TextEncoder().encode("%PDF-1.7\ncertificate");
    const urls: string[] = [];
    const provider = new DocuSignLicenseSignatureProvider(
      PROVIDER_ID,
      ACCOUNT_ID,
      "https://www.docusign.net/restapi",
      {
        accessToken: ACCESS_TOKEN,
        fetchImplementation: (async (input) => {
          const url = String(input);
          urls.push(url);
          return new Response(
            url.includes("/certificate") ? certificate : completed,
            { headers: { "content-type": "application/pdf" } },
          );
        }) as typeof fetch,
      },
    );

    await expect(
      provider.fetchCompletionArtifacts({
        completionProofId: "provider-envelope-1",
        providerEnvelopeId: "provider-envelope-1",
      }),
    ).resolves.toEqual({
      certificate: { bytes: certificate, contentType: "application/pdf" },
      completedDocument: { bytes: completed, contentType: "application/pdf" },
    });
    expect(urls.sort()).toEqual(
      [
        "https://www.docusign.net/restapi/v2.1/accounts/account-123/envelopes/provider-envelope-1/documents/certificate",
        "https://www.docusign.net/restapi/v2.1/accounts/account-123/envelopes/provider-envelope-1/documents/combined?certificate=false",
      ].sort(),
    );
  });

  it("verifies the exact Connect body and normalizes a completed JSON SIM event", async () => {
    const now = new Date("2026-08-24T03:00:00.000Z");
    const payload = connectPayload({
      completedDateTime: "2026-08-24T02:59:55.000Z",
      event: "envelope-completed",
      generatedDateTime: "2026-08-24T03:00:00.000Z",
      signerStatus: "completed",
    });
    const rawPayload = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
    const signature = createHmac("sha256", SECRET)
      .update(rawPayload)
      .digest("base64");
    const verifier = new DocuSignLicenseSignatureWebhookVerifier(
      PROVIDER_ID,
      ACCOUNT_ID,
      SECRET,
      { clock: { now: () => now } },
    );
    const payloadSha256 = createHash("sha256").update(rawPayload).digest("hex");

    await expect(
      verifier.verify({
        algorithm: "HMACSHA256",
        payload,
        provider: PROVIDER_ID,
        rawPayload,
        signature,
        timestamp: undefined,
      }),
    ).resolves.toEqual({
      normalizedPayload: {
        completionProofId: "provider-envelope-1",
        envelopeId: "license-signature-client-1",
        eventId: `docusign:${payloadSha256}`,
        occurredAt: "2026-08-24T02:59:55.000Z",
        providerEnvelopeId: "provider-envelope-1",
        signerEmail: "signer@example.com",
        signerName: "서명자",
        status: "completed",
        workspaceId: "workspace-1",
      },
      payloadSha256,
    });
  });

  it("rejects changed raw bytes and authenticated events from another account", async () => {
    const now = new Date("2026-08-24T03:00:00.000Z");
    const payload = connectPayload({
      event: "envelope-sent",
      generatedDateTime: now.toISOString(),
      signerStatus: "sent",
    });
    const rawPayload = Buffer.from(JSON.stringify(payload), "utf8");
    const verifier = new DocuSignLicenseSignatureWebhookVerifier(
      PROVIDER_ID,
      ACCOUNT_ID,
      SECRET,
      { clock: { now: () => now } },
    );

    await expect(
      verifier.verify({
        payload,
        provider: PROVIDER_ID,
        rawPayload: Buffer.from(`${rawPayload.toString("utf8")} `),
        signature: createHmac("sha256", SECRET).update(rawPayload).digest("base64"),
        timestamp: undefined,
      }),
    ).rejects.toBeInstanceOf(DomainForbiddenError);

    const otherAccountPayload = connectPayload({
      accountId: "other-account",
      event: "envelope-sent",
      generatedDateTime: now.toISOString(),
      signerStatus: "sent",
    });
    const otherRaw = Buffer.from(JSON.stringify(otherAccountPayload));
    await expect(
      verifier.verify({
        payload: otherAccountPayload,
        provider: PROVIDER_ID,
        rawPayload: otherRaw,
        signature: createHmac("sha256", SECRET).update(otherRaw).digest("base64"),
        timestamp: undefined,
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});

function connectPayload(input: {
  accountId?: string;
  completedDateTime?: string;
  event: string;
  generatedDateTime: string;
  signerStatus: string;
}) {
  return {
    apiVersion: "v2.1",
    configurationId: 123,
    data: {
      accountId: input.accountId ?? ACCOUNT_ID,
      envelopeId: "provider-envelope-1",
      envelopeSummary: {
        ...(input.completedDateTime
          ? { completedDateTime: input.completedDateTime }
          : { sentDateTime: input.generatedDateTime }),
        customFields: {
          textCustomFields: [
            {
              name: "artist_guild_envelope_id",
              value: "license-signature-client-1",
            },
            {
              name: "artist_guild_workspace_id",
              value: "workspace-1",
            },
          ],
        },
        envelopeId: "provider-envelope-1",
        recipients: {
          signers: [
            {
              email: "signer@example.com",
              name: "서명자",
              status: input.signerStatus,
            },
          ],
        },
      },
    },
    event: input.event,
    generatedDateTime: input.generatedDateTime,
    retryCount: 0,
    uri: "/restapi/v2.1/accounts/account-123/envelopes/provider-envelope-1",
  };
}
