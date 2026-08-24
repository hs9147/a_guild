import { createHmac } from "node:crypto";
import { DomainForbiddenError } from "@artist-guild/domain";
import { describe, expect, it } from "vitest";
import { HmacCaseResponseDeliveryWebhookVerifier, canonicalCaseResponseDeliveryWebhookJson } from "../src/index.js";

describe("HmacCaseResponseDeliveryWebhookVerifier", () => {
  const now = new Date("2026-08-13T00:00:00.000Z");
  const payload = { deliveryId: "delivery-1", eventId: "event-1", occurredAt: now.toISOString(), providerMessageId: "message-1", status: "delivered", workspaceId: "workspace-1" };
  it("accepts canonical current/rotated signatures and returns the payload digest", async () => {
    const oldSecret = "old-case-response-webhook-secret-123456";
    const verifier = new HmacCaseResponseDeliveryWebhookVerifier("mail-provider", "new-case-response-webhook-secret-123456", { clock: { now: () => now }, verificationSecrets: [oldSecret] });
    const timestamp = String(Math.floor(now.getTime() / 1_000));
    const signature = createHmac("sha256", oldSecret).update(`${timestamp}.${canonicalCaseResponseDeliveryWebhookJson(payload)}`).digest("hex");
    await expect(verifier.verify({ payload, provider: "mail-provider", signature: `sha256=${signature}`, timestamp })).resolves.toEqual({ payloadSha256: expect.stringMatching(/^[0-9a-f]{64}$/u) });
  });
  it("rejects stale timestamps, provider mismatch and invalid signatures without leaking details", async () => {
    const verifier = new HmacCaseResponseDeliveryWebhookVerifier("mail-provider", "new-case-response-webhook-secret-123456", { clock: { now: () => now } });
    for (const input of [
      { provider: "other", signature: `sha256=${"a".repeat(64)}`, timestamp: String(Math.floor(now.getTime() / 1_000)) },
      { provider: "mail-provider", signature: `sha256=${"a".repeat(64)}`, timestamp: "1" },
    ]) await expect(verifier.verify({ payload, ...input })).rejects.toBeInstanceOf(DomainForbiddenError);
  });
});
