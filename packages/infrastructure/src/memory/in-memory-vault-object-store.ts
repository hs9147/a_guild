import { createHash } from "node:crypto";

import type {
  CreateVaultUploadTargetInput,
  CopyVaultObjectInput,
  PutVaultObjectInput,
  StoreVaultObjectInput,
  VaultObjectInspection,
  VaultObjectStore,
  VaultStoredObject,
} from "@artist-guild/domain";
import {
  VAULT_SIGNATURE_SAMPLE_SIZE,
  VaultObjectNotFoundError,
} from "@artist-guild/domain";
import type { VaultUploadTargetResponse } from "@artist-guild/contracts";

interface StoredObject {
  body: Uint8Array;
  contentType: string;
}

export interface InMemoryVaultObjectStoreOptions {
  uploadUrlPrefix?: string;
}

export class InMemoryVaultObjectStore implements VaultObjectStore {
  private readonly objects = new Map<string, StoredObject>();
  private readonly uploadUrlPrefix: string;

  constructor(options: InMemoryVaultObjectStoreOptions = {}) {
    this.uploadUrlPrefix =
      options.uploadUrlPrefix?.replace(/\/$/u, "") ||
      "/v1/vault/uploads";
  }

  async createUploadTarget(
    input: CreateVaultUploadTargetInput,
  ): Promise<VaultUploadTargetResponse> {
    return {
      expiresAt: input.expiresAt,
      headers: {
        "content-type": "application/octet-stream",
      },
      method: "PUT",
      url: `${this.uploadUrlPrefix}/${encodeURIComponent(input.fileId)}/content`,
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  async inspectAndHash(
    objectKey: string,
  ): Promise<VaultObjectInspection> {
    const object = this.objects.get(objectKey);

    if (!object) {
      throw new VaultObjectNotFoundError(
        "인메모리 Vault 객체를 찾을 수 없습니다.",
      );
    }

    return {
      contentType: object.contentType,
      headBytes: object.body.slice(0, VAULT_SIGNATURE_SAMPLE_SIZE),
      sha256: createHash("sha256").update(object.body).digest("hex"),
      sizeBytes: object.body.byteLength,
    };
  }

  async readObject(
    objectKey: string,
  ): Promise<AsyncIterable<Uint8Array>> {
    const object = this.objects.get(objectKey);

    if (!object) {
      throw new VaultObjectNotFoundError(
        "인메모리 Vault 객체를 찾을 수 없습니다.",
      );
    }

    const body = Uint8Array.from(object.body);

    return (async function* () {
      yield body;
    })();
  }

  async putObject(input: PutVaultObjectInput): Promise<void> {
    this.objects.set(input.objectKey, {
      body: Uint8Array.from(input.body),
      contentType: input.contentType,
    });
  }

  async copyObject(input: CopyVaultObjectInput): Promise<void> {
    const source = this.objects.get(input.sourceObjectKey);

    if (!source) {
      throw new VaultObjectNotFoundError(
        "인메모리 Vault 객체를 찾을 수 없습니다.",
      );
    }

    const sha256 = createHash("sha256")
      .update(source.body)
      .digest("hex");

    if (
      sha256 !== input.sha256 ||
      source.contentType !== input.contentType
    ) {
      throw new Error("source 객체의 무결성 기록이 일치하지 않습니다.");
    }

    this.objects.set(input.destinationObjectKey, {
      body: Uint8Array.from(source.body),
      contentType: source.contentType,
    });
  }

  async storeObject(
    input: StoreVaultObjectInput,
  ): Promise<VaultStoredObject> {
    await this.putObject(input);
    return {
      sha256: createHash("sha256")
        .update(input.body)
        .digest("hex"),
      sizeBytes: input.body.byteLength,
    };
  }
}
