import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidenceManifestPublicKeyJwk,
  EvidenceManifestVerificationKeyResponse,
} from "@artist-guild/contracts";
import {
  canonicalizeEvidenceManifest,
  type EvidenceManifestIntegrityService,
} from "@artist-guild/domain";

export interface Ed25519EvidenceManifestIntegrityOptions {
  keyId?: string;
  verificationPublicKeys?: Record<string, string | Uint8Array>;
}

export class Ed25519EvidenceManifestIntegrity
  implements EvidenceManifestIntegrityService
{
  private readonly keyId: string;
  private readonly privateKey: KeyObject;
  private readonly verificationKeys = new Map<string, KeyObject>();

  constructor(
    privateKey: string | Uint8Array,
    options: Ed25519EvidenceManifestIntegrityOptions = {},
  ) {
    this.privateKey = requireEd25519PrivateKey(privateKey);
    this.keyId = normalizedKeyId(options.keyId ?? "evidence-ed25519-v1");
    this.verificationKeys.set(
      this.keyId,
      createPublicKey(
        this.privateKey.export({ format: "pem", type: "pkcs8" }),
      ),
    );

    for (const [rawKeyId, publicKey] of Object.entries(
      options.verificationPublicKeys ?? {},
    )) {
      const keyId = normalizedKeyId(rawKeyId);
      if (keyId === this.keyId) {
        throw new Error(
          "활성 증거 manifest 서명 키 ID는 이전 공개 검증 키에서 중복될 수 없습니다.",
        );
      }
      this.verificationKeys.set(keyId, requireEd25519PublicKey(publicKey));
    }
  }

  async seal(
    manifest: EvidenceManifest,
  ): Promise<EvidenceManifestIntegrity> {
    const canonical = canonicalizeEvidenceManifest(manifest);
    return {
      algorithm: "ed25519",
      keyId: this.keyId,
      manifestSha256: createHash("sha256").update(canonical).digest("hex"),
      signature: sign(null, canonical, this.privateKey).toString("base64url"),
    };
  }

  verificationKey(
    keyId: string,
  ): EvidenceManifestVerificationKeyResponse | null {
    const publicKey = this.verificationKeys.get(keyId);
    if (!publicKey) return null;

    const exported = publicKey.export({ format: "jwk" });
    if (
      exported.kty !== "OKP" ||
      exported.crv !== "Ed25519" ||
      typeof exported.x !== "string"
    ) {
      throw new Error("Ed25519 공개 검증 키를 JWK로 내보내지 못했습니다.");
    }
    return {
      algorithm: "ed25519",
      keyId,
      publicKeyJwk: {
        crv: "Ed25519",
        kty: "OKP",
        x: exported.x,
      } satisfies EvidenceManifestPublicKeyJwk,
    };
  }

  verify(
    manifest: EvidenceManifest,
    integrity: EvidenceManifestIntegrity,
  ): boolean {
    if (
      integrity.algorithm !== "ed25519" ||
      !/^[a-f0-9]{64}$/u.test(integrity.manifestSha256) ||
      !/^[A-Za-z0-9_-]{86}$/u.test(integrity.signature)
    ) {
      return false;
    }
    const publicKey = this.verificationKeys.get(integrity.keyId);
    if (!publicKey) return false;

    const canonical = canonicalizeEvidenceManifest(manifest);
    const manifestSha256 = createHash("sha256")
      .update(canonical)
      .digest("hex");
    if (manifestSha256 !== integrity.manifestSha256) return false;

    return verify(
      null,
      canonical,
      publicKey,
      Buffer.from(integrity.signature, "base64url"),
    );
  }
}

function normalizedKeyId(value: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 200) {
    throw new Error("증거 manifest 검증 키 ID가 올바르지 않습니다.");
  }
  return normalized;
}

function requireEd25519PrivateKey(value: string | Uint8Array): KeyObject {
  const key = createPrivateKey(value);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("증거 manifest 개인키는 Ed25519 키여야 합니다.");
  }
  return key;
}

function requireEd25519PublicKey(value: string | Uint8Array): KeyObject {
  const key = createPublicKey(value);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("증거 manifest 공개 검증 키는 Ed25519 키여야 합니다.");
  }
  return key;
}
