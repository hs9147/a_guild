export interface VerifyCaseResponseDeliveryWebhookInput {
  payload: unknown;
  provider: string;
  signature: string | undefined;
  timestamp: string | undefined;
}

export interface CaseResponseDeliveryWebhookVerifier {
  verify(input: VerifyCaseResponseDeliveryWebhookInput): Promise<{ payloadSha256: string }>;
}
