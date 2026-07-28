import { createHash } from "node:crypto";

import type {
  CreateVaultUploadTargetInput,
  PutVaultObjectInput,
  VaultObjectInspection,
  VaultObjectStore,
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

export class InMemoryVaultObjectStore implements VaultObjectStore {
  private readonly objects = new Map<string, StoredObject>();

  async createUploadTarget(
    input: CreateVaultUploadTargetInput,
  ): Promise<VaultUploadTargetResponse> {
    return {
      expiresAt: input.expiresAt,
      headers: {
        "content-type": "application/octet-stream",
      },
      method: "PUT",
      url: `/v1/vault/uploads/${encodeURIComponent(input.fileId)}/content`,
    };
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
}
