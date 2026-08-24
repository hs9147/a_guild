import { describe, expect, it } from "vitest";

import { HttpJsonWorkspaceEmailInvitationProvider } from "../src/index.js";

describe("HTTP JSON workspace email invitation provider", () => {
  it("sends the acceptance URL with auth and a stable idempotency key", async () => {
    let request: Request | undefined;
    const provider = new HttpJsonWorkspaceEmailInvitationProvider(
      "mail-test",
      "https://mailer.example.test/invitations",
      {
        authTokenResolver: async () => "rotated-token",
        fetchImplementation: async (input, init) => {
          request = new Request(input, init);
          return Response.json({
            providerMessageId: "message-1",
            sentAt: "2026-08-24T01:00:00.000Z",
          });
        },
        requireAuthToken: true,
        requireHttps: true,
      },
    );
    const result = await provider.send({
      acceptUrl:
        "https://app.example.test/accept?accessToken=secret-token",
      email: "invitee@example.test",
      expiresAt: "2026-08-31T01:00:00.000Z",
      idempotencyKey: "delivery-1",
      invitationId: "invitation-1",
      role: "editor",
      workspaceId: "workspace-1",
    });

    expect(result).toEqual({
      providerMessageId: "message-1",
      sentAt: "2026-08-24T01:00:00.000Z",
    });
    expect(request?.headers.get("authorization")).toBe(
      "Bearer rotated-token",
    );
    expect(request?.headers.get("idempotency-key")).toBe("delivery-1");
    await expect(request?.json()).resolves.toMatchObject({
      acceptUrl: expect.stringContaining("secret-token"),
      email: "invitee@example.test",
      invitationId: "invitation-1",
    });
  });

  it("rejects insecure production endpoints and malformed responses", async () => {
    expect(
      () =>
        new HttpJsonWorkspaceEmailInvitationProvider(
          "mail-test",
          "http://mailer.example.test/invitations",
          { requireHttps: true },
        ),
    ).toThrow(/보안 정책/u);
    const provider = new HttpJsonWorkspaceEmailInvitationProvider(
      "mail-test",
      "https://mailer.example.test/invitations",
      {
        fetchImplementation: async () => Response.json({ ok: true }),
      },
    );
    await expect(
      provider.send({
        acceptUrl: "https://app.example.test/accept",
        email: "invitee@example.test",
        expiresAt: "2026-08-31T01:00:00.000Z",
        idempotencyKey: "delivery-1",
        invitationId: "invitation-1",
        role: "viewer",
        workspaceId: "workspace-1",
      }),
    ).rejects.toMatchObject({ code: "invalid_provider_response" });
  });
});
