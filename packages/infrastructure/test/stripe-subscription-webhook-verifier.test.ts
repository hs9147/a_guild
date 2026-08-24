import { createHmac } from "node:crypto";

import {
  DomainForbiddenError,
  DomainValidationError,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import { StripeSubscriptionWebhookVerifier } from "../src/index.js";

const now = new Date("2026-08-24T03:00:00.000Z");
const timestamp = Math.floor(now.getTime() / 1_000);
const activeSecret = "whsec_active_test_secret_123456789";
const previousSecret = "whsec_previous_test_secret_123456";
const pricePlans = {
  price_creator_monthly: {
    limits: {
      maxMonthlyMonitoringRuns: 300,
      maxStorageBytes: 10 * 1024 * 1024 * 1024,
      maxWorks: 30,
      minimumMonitoringIntervalMinutes: 360,
    },
    plan: "creator" as const,
  },
};

describe("Stripe subscription webhook verifier", () => {
  it("verifies the exact raw body with a rotated v1 signature and maps subscription entitlement", async () => {
    const payload = stripeEvent();
    const rawPayload = Buffer.from(
      ` {\n  "id": "${payload.id}", "object":"event", "type":"${payload.type}", "created":${payload.created}, "livemode":false, "data":${JSON.stringify(payload.data)}\n}`,
      "utf8",
    );
    const verifier = new StripeSubscriptionWebhookVerifier(
      "stripe",
      activeSecret,
      pricePlans,
      {
        clock: { now: () => now },
        expectedLivemode: false,
        verificationSecrets: [previousSecret],
      },
    );

    await expect(verifier.verify({
      payload: JSON.parse(rawPayload.toString("utf8")),
      provider: "stripe",
      rawPayload,
      signature: stripeSignature(rawPayload, previousSecret),
      timestamp: undefined,
    })).resolves.toEqual({
      normalizedPayload: {
        eventId: "evt_subscription_updated_1",
        limits: pricePlans.price_creator_monthly.limits,
        occurredAt: now.toISOString(),
        plan: "creator",
        providerCustomerId: "cus_artist_1",
        providerSubscriptionId: "sub_artist_1",
        status: "active",
        workspaceId: "workspace-stripe-1",
      },
      payloadSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
    });
  });

  it("rejects modified parsed bodies, stale signatures and invalid signatures", async () => {
    const payload = stripeEvent();
    const rawPayload = Buffer.from(JSON.stringify(payload));
    const verifier = new StripeSubscriptionWebhookVerifier(
      "stripe",
      activeSecret,
      pricePlans,
      { clock: { now: () => now }, expectedLivemode: false },
    );
    const validSignature = stripeSignature(rawPayload, activeSecret);
    await expect(verifier.verify({
      payload: { ...payload, id: "evt_tampered" },
      provider: "stripe",
      rawPayload,
      signature: validSignature,
      timestamp: undefined,
    })).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(verifier.verify({
      payload,
      provider: "stripe",
      rawPayload,
      signature: `t=${timestamp - 1_000},v1=${"a".repeat(64)}`,
      timestamp: undefined,
    })).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(verifier.verify({
      payload,
      provider: "stripe",
      rawPayload,
      signature: `t=${timestamp},v1=${"a".repeat(64)}`,
      timestamp: undefined,
    })).rejects.toBeInstanceOf(DomainForbiddenError);
  });

  it("fails closed on livemode and unknown price mismatches", async () => {
    const verifier = new StripeSubscriptionWebhookVerifier(
      "stripe",
      activeSecret,
      pricePlans,
      { clock: { now: () => now }, expectedLivemode: true },
    );
    const payload = stripeEvent();
    const rawPayload = Buffer.from(JSON.stringify(payload));
    await expect(verifier.verify({
      payload,
      provider: "stripe",
      rawPayload,
      signature: stripeSignature(rawPayload, activeSecret),
      timestamp: undefined,
    })).rejects.toBeInstanceOf(DomainValidationError);

    const unknownPrice = stripeEvent();
    unknownPrice.livemode = true;
    unknownPrice.data.object.items.data[0]!.price.id = "price_unknown";
    const unknownRaw = Buffer.from(JSON.stringify(unknownPrice));
    await expect(verifier.verify({
      payload: unknownPrice,
      provider: "stripe",
      rawPayload: unknownRaw,
      signature: stripeSignature(unknownRaw, activeSecret),
      timestamp: undefined,
    })).rejects.toBeInstanceOf(DomainValidationError);
  });

  it("authenticates and acknowledges unrelated signed Stripe events without applying entitlement", async () => {
    const verifier = new StripeSubscriptionWebhookVerifier(
      "stripe",
      activeSecret,
      pricePlans,
      { clock: { now: () => now }, expectedLivemode: false },
    );
    const payload = {
      created: timestamp,
      data: { object: { id: "in_1", object: "invoice" } },
      id: "evt_invoice_1",
      livemode: false,
      object: "event",
      type: "invoice.created",
    };
    const rawPayload = Buffer.from(JSON.stringify(payload));
    await expect(verifier.verify({
      payload,
      provider: "stripe",
      rawPayload,
      signature: stripeSignature(rawPayload, activeSecret),
      timestamp: undefined,
    })).resolves.toEqual({
      ignored: true,
      payloadSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
    });
  });
});

function stripeEvent() {
  return {
    created: timestamp,
    data: {
      object: {
        customer: "cus_artist_1",
        id: "sub_artist_1",
        items: {
          data: [
            {
              id: "si_artist_1",
              price: { id: "price_creator_monthly", object: "price" },
            },
          ],
          object: "list",
        },
        metadata: { artist_guild_workspace_id: "workspace-stripe-1" },
        object: "subscription",
        status: "active",
      },
    },
    id: "evt_subscription_updated_1",
    livemode: false,
    object: "event",
    type: "customer.subscription.updated",
  };
}

function stripeSignature(rawPayload: Uint8Array, secret: string): string {
  const signature = createHmac("sha256", secret)
    .update(Buffer.from(`${timestamp}.`))
    .update(rawPayload)
    .digest("hex");
  return `t=${timestamp},v1=${signature}`;
}
