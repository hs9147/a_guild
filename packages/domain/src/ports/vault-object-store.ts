import type {
  VaultDownloadTargetResponse,
  VaultUploadTargetResponse,
} from "@artist-guild/contracts";

export interface CreateVaultDownloadTargetInput {
  contentType: string;
  downloadPath?: string;
  expiresAt: string;
  fileId: string;
  fileName: string;
  objectKey: string;
}

export interface ReadVaultDownloadTargetInput {
  fileId: string;
  now: string;
  objectKey: string;
  token: string;
}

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
  headBytes: Uint8Array;
  sha256: string;
  sizeBytes: number;
}

export interface PutVaultObjectInput {
  body: Uint8Array;
  contentType: string;
  objectKey: string;
}

export interface CopyVaultObjectInput {
  contentType: string;
  destinationObjectKey: string;
  sha256: string;
  sourceObjectKey: string;
}

export interface StoreVaultObjectInput
  extends PutVaultObjectInput {
  metadata?: Record<string, string>;
}

export interface VaultStoredObject {
  sha256: string;
  sizeBytes: number;
}

export interface VaultObjectStore {
  copyObject?(input: CopyVaultObjectInput): Promise<void>;
  createDownloadTarget?(
    input: CreateVaultDownloadTargetInput,
  ): Promise<VaultDownloadTargetResponse>;
  createUploadTarget(
    input: CreateVaultUploadTargetInput,
  ): Promise<VaultUploadTargetResponse>;
  deleteObject?(objectKey: string): Promise<void>;
  inspectAndHash(objectKey: string): Promise<VaultObjectInspection>;
  putObject?(input: PutVaultObjectInput): Promise<void>;
  readObject(objectKey: string): Promise<AsyncIterable<Uint8Array>>;
  readDownloadTarget?(
    input: ReadVaultDownloadTargetInput,
  ): Promise<AsyncIterable<Uint8Array>>;
  storeObject?(
    input: StoreVaultObjectInput,
  ): Promise<VaultStoredObject>;
}

export class VaultObjectNotFoundError extends Error {
  override readonly name = "VaultObjectNotFoundError";
}

export class VaultDownloadAuthorizationError extends Error {
  override readonly name = "VaultDownloadAuthorizationError";
}

export const VAULT_SIGNATURE_SAMPLE_SIZE = 16;
