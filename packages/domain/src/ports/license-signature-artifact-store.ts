export type LicenseSignatureArtifactKind =
  | "completed_document"
  | "completion_certificate"
  | "source_document";

export interface StoreLicenseSignatureArtifactInput {
  archivedAt: string;
  bytes: Uint8Array;
  contentType: string;
  envelopeId: string;
  kind: LicenseSignatureArtifactKind;
  sha256: string;
  workspaceId: string;
}

export interface StoredLicenseSignatureArtifact {
  archivedAt: string;
  contentType: string;
  objectKey: string;
  sha256: string;
  sizeBytes: number;
}

export interface ReadLicenseSignatureArtifactInput {
  contentType: string;
  envelopeId: string;
  kind: LicenseSignatureArtifactKind;
  sha256: string;
  sizeBytes: number;
  workspaceId: string;
}

export interface ReadLicenseSignatureArtifactResult {
  bytes: Uint8Array;
  contentType: string;
  sha256: string;
  sizeBytes: number;
}

export interface LicenseSignatureArtifactStore {
  read(
    input: ReadLicenseSignatureArtifactInput,
  ): Promise<ReadLicenseSignatureArtifactResult>;
  store(
    input: StoreLicenseSignatureArtifactInput,
  ): Promise<StoredLicenseSignatureArtifact>;
}

export class LicenseSignatureArtifactStoreError extends Error {
  override readonly name = "LicenseSignatureArtifactStoreError";

  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
