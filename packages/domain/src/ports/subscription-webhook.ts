import type { SubscriptionProviderWebhookRequest } from "@artist-guild/contracts";

export interface VerifySubscriptionProviderWebhookInput {
  payload: unknown;
  provider: string;
  rawPayload?: Uint8Array;
  signature: string | undefined;
  timestamp: string | undefined;
}

export interface SubscriptionProviderWebhookVerifier {
  verify(
    input: VerifySubscriptionProviderWebhookInput,
  ): Promise<{
    ignored?: boolean;
    normalizedPayload?: SubscriptionProviderWebhookRequest;
    payloadSha256: string;
  }>;
}
