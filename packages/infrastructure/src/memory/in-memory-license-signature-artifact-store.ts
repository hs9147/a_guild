import { createHash } from "node:crypto";

import {
  LicenseSignatureArtifactStoreError,
  type LicenseSignatureArtifactStore,
  type ReadLicenseSignatureArtifactInput,
  type ReadLicenseSignatureArtifactResult,
  type StoreLicenseSignatureArtifactInput,
  type StoredLicenseSignatureArtifact,
} from "@artist-guild/domain";

interface StoredObject extends StoredLicenseSignatureArtifact {
  bytes: Uint8Array;
}

export class InMemoryLicenseSignatureArtifactStore
  implements LicenseSignatureArtifactStore
{
  private readonly objects = new Map<string, StoredObject>();

  async store(
    input: StoreLicenseSignatureArtifactInput,
  ): Promise<StoredLicenseSignatureArtifact> {
    assertArtifactIntegrity(input);
    const objectKey = licenseSignatureArtifactObjectKey(input);
    const existing = this.objects.get(objectKey);
    if (existing) {
      if (
        existing.sha256 !== input.sha256 ||
        existing.contentType !== input.contentType ||
        existing.sizeBytes !== input.bytes.byteLength
      ) {
        throw new LicenseSignatureArtifactStoreError(
          "signature_artifact_conflict",
          "동일한 전자서명 보관 경로에 다른 산출물이 이미 있습니다.",
        );
      }
      return publicRecord(existing);
    }
    const stored: StoredObject = {
      archivedAt: new Date(input.archivedAt).toISOString(),
      bytes: Uint8Array.from(input.bytes),
      contentType: input.contentType,
      objectKey,
      sha256: input.sha256,
      sizeBytes: input.bytes.byteLength,
    };
    this.objects.set(objectKey, stored);
    return publicRecord(stored);
  }

  async read(
    input: ReadLicenseSignatureArtifactInput,
  ): Promise<ReadLicenseSignatureArtifactResult> {
    const objectKey = licenseSignatureArtifactObjectKey(input);
    const stored = this.objects.get(objectKey);
    if (!stored) {
      throw new LicenseSignatureArtifactStoreError(
        "signature_artifact_not_found",
        "전자서명 WORM 산출물을 찾을 수 없습니다.",
      );
    }
    if (
      stored.sha256 !== input.sha256 ||
      stored.contentType !== input.contentType ||
      stored.sizeBytes !== input.sizeBytes ||
      createHash("sha256").update(stored.bytes).digest("hex") !== input.sha256
    ) {
      throw new LicenseSignatureArtifactStoreError(
        "signature_artifact_integrity_failed",
        "전자서명 WORM 산출물 무결성 검증에 실패했습니다.",
      );
    }
    return {
      bytes: Uint8Array.from(stored.bytes),
      contentType: stored.contentType,
      sha256: stored.sha256,
      sizeBytes: stored.sizeBytes,
    };
  }

  find(objectKey: string): StoredObject | null {
    const stored = this.objects.get(objectKey);
    return stored
      ? { ...stored, bytes: Uint8Array.from(stored.bytes) }
      : null;
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }
}

export function licenseSignatureArtifactObjectKey(
  input: Pick<
    StoreLicenseSignatureArtifactInput,
    "envelopeId" | "kind" | "sha256" | "workspaceId"
  >,
): string {
  return [
    "workspaces",
    encodeURIComponent(input.workspaceId),
    "license-signatures",
    encodeURIComponent(input.envelopeId),
    input.kind,
    input.sha256,
  ].join("/");
}

function assertArtifactIntegrity(input: StoreLicenseSignatureArtifactInput) {
  if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength < 1) {
    throw new LicenseSignatureArtifactStoreError(
      "signature_artifact_invalid",
      "전자서명 보관 산출물이 비어 있습니다.",
    );
  }
  const actual = createHash("sha256").update(input.bytes).digest("hex");
  if (actual !== input.sha256) {
    throw new LicenseSignatureArtifactStoreError(
      "signature_artifact_integrity_failed",
      "전자서명 보관 산출물의 SHA-256이 일치하지 않습니다.",
    );
  }
  if (!Number.isFinite(new Date(input.archivedAt).getTime())) {
    throw new LicenseSignatureArtifactStoreError(
      "signature_artifact_invalid",
      "전자서명 산출물 보관 시각이 올바르지 않습니다.",
    );
  }
}

function publicRecord(stored: StoredObject): StoredLicenseSignatureArtifact {
  const { bytes: _bytes, ...record } = stored;
  return { ...record };
}
