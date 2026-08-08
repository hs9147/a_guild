import { describe, expect, it, vi } from "vitest";

import { HttpNotificationEmailProvider } from "../src/index.js";

const input = {
  body: "만료 예정 본문",
  idempotencyKey: "delivery-1",
  notificationId: "notification-1",
  subject: "라이선스 만료 예정",
  to: "artist@example.com",
  workspaceId: "workspace-1",
};

describe("HttpNotificationEmailProvider", () => {
  it("posts a bounded JSON contract with authentication", async () => {
    const fetchImplementation = vi.fn(async () =>
      new Response(
        JSON.stringify({
          providerMessageId: "message-1",
          sentAt: "2026-08-01T00:00:00.000Z",
        }),
        { headers: { "content-type": "application/json" }, status: 200 },
      ),
    );
    const provider = new HttpNotificationEmailProvider(
      "https://email-provider.example/v1/send",
      {
        authToken: "secret-token",
        fetchImplementation,
      },
    );

    await expect(provider.send(input)).resolves.toEqual({
      providerMessageId: "message-1",
      sentAt: "2026-08-01T00:00:00.000Z",
    });
    expect(fetchImplementation).toHaveBeenCalledWith(
      new URL("https://email-provider.example/v1/send"),
      expect.objectContaining({
        body: JSON.stringify(input),
        headers: expect.objectContaining({
          authorization: "Bearer secret-token",
          "content-type": "application/json",
        }),
        method: "POST",
        redirect: "error",
      }),
    );
  });

  it("maps provider rejection without leaking the response body", async () => {
    const provider = new HttpNotificationEmailProvider(
      "https://email-provider.example/v1/send",
      {
        fetchImplementation: vi.fn(async () =>
          new Response("private provider failure", { status: 503 }),
        ),
      },
    );

    await expect(provider.send(input)).rejects.toMatchObject({
      code: "provider_rejected",
      message: expect.not.stringContaining("private provider failure"),
    });
  });
});
