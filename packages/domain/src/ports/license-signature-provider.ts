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

export interface LicenseSignatureProvider {
  readonly providerId: string;
  createEnvelope(
    input: CreateLicenseSignatureProviderEnvelopeInput,
  ): Promise<CreateLicenseSignatureProviderEnvelopeResult>;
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
  payload: unknown;
  provider: string;
  signature: string | undefined;
  timestamp: string | undefined;
}

export interface LicenseSignatureWebhookVerifier {
  verify(
    input: VerifyLicenseSignatureWebhookInput,
  ): Promise<{ payloadSha256: string }>;
}
