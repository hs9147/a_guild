import type { SendCaseResponseDeliveryInput } from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import { HttpJsonCaseResponseDeliveryProvider } from "../src/index.js";

const input: SendCaseResponseDeliveryInput = {
  approvedRevision: {
    body: "저작물 사용 중단을 요청합니다.",
    channel: "email",
    createdAt: "2026-08-13T00:00:00.000Z",
    createdBySubject: "owner-1",
    recipientAddress: "rights@example.org",
    recipientName: "권리 담당자",
    revisionNumber: 1,
    subject: "저작물 사용 중단 요청",
  },
  approvedRevisionNumber: 1,
  caseId: "case-1",
  deliveryId: "delivery-1",
  idempotencyKey: "send-once-1",
  responseId: "response-1",
  responseType: "takedown_request",
  workspaceId: "workspace-1",
};

describe("HttpJsonCaseResponseDeliveryProvider", () => {
  it("posts the exact approved revision with bearer auth and idempotency", async () => {
    const fetchImplementation = vi.fn(async () => new Response(
      JSON.stringify({
        providerMessageId: "provider-message-1",
        submittedAt: "2026-08-13T01:00:00+00:00",
      }),
      { headers: { "content-type": "application/json" }, status: 200 },
    ));
    const provider = new HttpJsonCaseResponseDeliveryProvider(
      "mail-adapter-v1",
      "https://delivery.example/v1/send",
      { authToken: "delivery-secret", fetchImplementation },
    );

    await expect(provider.send(input)).resolves.toEqual({
      providerMessageId: "provider-message-1",
      submittedAt: "2026-08-13T01:00:00.000Z",
    });
    expect(fetchImplementation).toHaveBeenCalledWith(
      new URL("https://delivery.example/v1/send"),
      expect.objectContaining({
        body: JSON.stringify(input),
        headers: expect.objectContaining({
          accept: "application/json",
          authorization: "Bearer delivery-secret",
          "content-type": "application/json",
          "idempotency-key": input.idempotencyKey,
        }),
        method: "POST",
        redirect: "error",
      }),
    );
  });

  it("resolves rotating authentication for each call", async () => {
    const authTokenResolver = vi.fn(async () => "rotated-secret");
    const fetchImplementation = vi.fn(async () => new Response(
      JSON.stringify({
        providerMessageId: "provider-message-2",
        submittedAt: "2026-08-13T01:00:00.000Z",
      }),
      { headers: { "content-type": "application/problem+json" } },
    ));
    const provider = new HttpJsonCaseResponseDeliveryProvider(
      "mail-adapter-v1",
      "https://delivery.example/v1/send",
      { authTokenResolver, fetchImplementation, requireAuthToken: true },
    );

    await provider.send(input);
    expect(authTokenResolver).toHaveBeenCalledOnce();
    expect(fetchImplementation).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        headers: expect.objectContaining({
          authorization: "Bearer rotated-secret",
        }),
      }),
    );
  });

  it("maps rejection without leaking a private response body", async () => {
    const provider = new HttpJsonCaseResponseDeliveryProvider(
      "mail-adapter-v1",
      "https://delivery.example/v1/send",
      {
        fetchImplementation: vi.fn(async () =>
          new Response("private provider details", { status: 503 }),
        ),
      },
    );

    await expect(provider.send(input)).rejects.toMatchObject({
      code: "provider_rejected",
      message: expect.not.stringContaining("private provider details"),
    });
  });

  it("rejects non-JSON, oversized, and incomplete provider responses", async () => {
    const responses = [
      new Response("ok", { headers: { "content-type": "text/plain" } }),
      new Response(JSON.stringify({ providerMessageId: "x" }), {
        headers: { "content-type": "application/json" },
      }),
      new Response(JSON.stringify({
        providerMessageId: "x",
        submittedAt: "not-a-date",
      }), { headers: { "content-type": "application/json" } }),
      new Response(JSON.stringify({
        providerMessageId: "x".repeat(100),
        submittedAt: "2026-08-13T00:00:00.000Z",
      }), { headers: { "content-type": "application/json" } }),
    ];
    const provider = new HttpJsonCaseResponseDeliveryProvider(
      "mail-adapter-v1",
      "https://delivery.example/v1/send",
      {
        fetchImplementation: vi.fn(async () => responses.shift()!),
        maximumResponseBytes: 80,
      },
    );

    for (let index = 0; index < 4; index += 1) {
      await expect(provider.send(input)).rejects.toMatchObject({
        code: "invalid_provider_response",
      });
    }
  });

  it("requires HTTPS and authentication when production policy is enabled", () => {
    expect(() => new HttpJsonCaseResponseDeliveryProvider(
      "mail-adapter-v1",
      "http://delivery.example/v1/send",
      { requireHttps: true },
    )).toThrow(/보안 정책/u);
    expect(() => new HttpJsonCaseResponseDeliveryProvider(
      "mail-adapter-v1",
      "https://delivery.example/v1/send",
      { requireAuthToken: true },
    )).toThrow(/인증 token/u);
  });
});
