import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
} from "@artist-guild/contracts";
import {
  canonicalizeEvidenceManifest,
  type EvidenceManifestIntegrityService,
} from "@artist-guild/domain";

export interface HmacEvidenceManifestIntegrityOptions {
  keyId?: string;
  verificationKeys?: Record<string, string | Uint8Array>;
}

export class HmacEvidenceManifestIntegrity
  implements EvidenceManifestIntegrityService
{
  private readonly key: Uint8Array;
  private readonly keyId: string;
  private readonly verificationKeys = new Map<string, Uint8Array>();

  constructor(
    secret: string | Uint8Array,
    options: HmacEvidenceManifestIntegrityOptions = {},
  ) {
    this.key = normalizedKey(secret);
    this.keyId = options.keyId?.trim() || "evidence-hmac-v1";
    this.verificationKeys.set(this.keyId, this.key);

    for (const [keyId, key] of Object.entries(
      options.verificationKeys ?? {},
    )) {
      const normalizedKeyId = keyId.trim();

      if (!normalizedKeyId) {
        throw new Error("증거 manifest 검증 키 ID가 필요합니다.");
      }

      if (normalizedKeyId === this.keyId) {
        throw new Error(
          "활성 증거 manifest 서명 키 ID는 이전 검증 키에서 중복될 수 없습니다.",
        );
      }

      this.verificationKeys.set(normalizedKeyId, normalizedKey(key));
    }
  }

  async seal(
    manifest: EvidenceManifest,
  ): Promise<EvidenceManifestIntegrity> {
    const canonical = canonicalizeEvidenceManifest(manifest);

    return {
      algorithm: "hmac-sha256",
      keyId: this.keyId,
      manifestSha256: createHash("sha256")
        .update(canonical)
        .digest("hex"),
      signature: signatureFor(canonical, this.key),
    };
  }

  verificationKey(): null {
    return null;
  }

  verify(
    manifest: EvidenceManifest,
    integrity: EvidenceManifestIntegrity,
  ): boolean {
    if (
      integrity.algorithm !== "hmac-sha256" ||
      !/^[a-f0-9]{64}$/u.test(integrity.manifestSha256) ||
      !/^[a-f0-9]{64}$/u.test(integrity.signature)
    ) {
      return false;
    }

    const verificationKey = this.verificationKeys.get(integrity.keyId);

    if (!verificationKey) {
      return false;
    }

    const canonical = canonicalizeEvidenceManifest(manifest);
    const expectedManifestSha256 = createHash("sha256")
      .update(canonical)
      .digest("hex");
    const expectedSignature = signatureFor(canonical, verificationKey);
    return (
      safeHexEqual(
        integrity.manifestSha256,
        expectedManifestSha256,
      ) && safeHexEqual(integrity.signature, expectedSignature)
    );
  }
}

function normalizedKey(value: string | Uint8Array): Uint8Array {
  const key =
    typeof value === "string"
      ? new TextEncoder().encode(value)
      : Uint8Array.from(value);

  if (key.byteLength < 32) {
    throw new Error(
      "증거 manifest 서명 비밀키는 32바이트 이상이어야 합니다.",
    );
  }

  return key;
}

function signatureFor(canonical: Uint8Array, key: Uint8Array): string {
  return createHmac("sha256", key).update(canonical).digest("hex");
}

function safeHexEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "hex");
  const rightBytes = Buffer.from(right, "hex");

  return (
    leftBytes.byteLength === rightBytes.byteLength &&
    timingSafeEqual(leftBytes, rightBytes)
  );
}
