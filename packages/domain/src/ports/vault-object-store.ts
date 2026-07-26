import type { VaultUploadTargetResponse } from "@artist-guild/contracts";

export interface CreateVaultUploadTargetInput {
  clientSha256: string;
  contentType: string;
  expiresAt: string;
  fileId: string;
  objectKey: string;
  sizeBytes: number;
}

export interface VaultObjectInspection {
  contentType: string;
  sha256: string;
  sizeBytes: number;
}

export interface PutVaultObjectInput {
  body: Uint8Array;
  contentType: string;
  objectKey: string;
}

export interface VaultObjectStore {
  createUploadTarget(
    input: CreateVaultUploadTargetInput,
  ): Promise<VaultUploadTargetResponse>;
  inspectAndHash(objectKey: string): Promise<VaultObjectInspection>;
  putObject?(input: PutVaultObjectInput): Promise<void>;
}

export class VaultObjectNotFoundError extends Error {
  override readonly name = "VaultObjectNotFoundError";
}
