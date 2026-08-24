export interface CreateLicenseSignatureProviderEnvelopeInput {
  clientEnvelopeId: string;
  documentBytes: Uint8Array;
  documentFileName: string;
  documentSha256: string;
  idempotencyKey: string;
  licenseDocumentId: string;
  licenseId: string;
  licenseRevisionNumber: number;
  signerEmail: string;
  signerName: string;
  workspaceId: string;
}

export interface CreateLicenseSignatureProviderEnvelopeResult {
  providerEnvelopeId: string;
  status: "pending" | "sent";
}

export interface FetchLicenseSignatureCompletionArtifactsInput {
  completionProofId: string;
  providerEnvelopeId: string;
}

export interface LicenseSignatureCompletionArtifact {
  bytes: Uint8Array;
  contentType: string;
}

export interface FetchLicenseSignatureCompletionArtifactsResult {
  certificate: LicenseSignatureCompletionArtifact;
  completedDocument: LicenseSignatureCompletionArtifact;
}

export interface LicenseSignatureProvider {
  readonly providerId: string;
  createEnvelope(
    input: CreateLicenseSignatureProviderEnvelopeInput,
  ): Promise<CreateLicenseSignatureProviderEnvelopeResult>;
  fetchCompletionArtifacts(
    input: FetchLicenseSignatureCompletionArtifactsInput,
  ): Promise<FetchLicenseSignatureCompletionArtifactsResult>;
}

export class LicenseSignatureProviderError extends Error {
  override readonly name = "LicenseSignatureProviderError";

  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export interface VerifyLicenseSignatureWebhookInput {
  algorithm?: string;
  payload: unknown;
  provider: string;
  rawPayload?: Uint8Array;
  signature: string | undefined;
  timestamp: string | undefined;
}

export interface LicenseSignatureWebhookVerifier {
  verify(
    input: VerifyLicenseSignatureWebhookInput,
  ): Promise<{
    normalizedPayload?: import("@artist-guild/contracts").LicenseSignatureWebhookRequest;
    payloadSha256: string;
  }>;
}
