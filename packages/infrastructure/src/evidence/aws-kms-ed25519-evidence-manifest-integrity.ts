import {
  GetPublicKeyCommand,
  KMSClient,
  SignCommand,
} from "@aws-sdk/client-kms";
import {
  createHash,
  createPublicKey,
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
  type CryptographicOperationObserver,
  type EvidenceManifestIntegrityService,
} from "@artist-guild/domain";

const KEY_SPEC = "ECC_NIST_EDWARDS25519";
const SIGNING_ALGORITHM = "ED25519_SHA_512";
const SIGNING_PAYLOAD_PREFIX =
  "artist-guild:evidence-manifest:v1:sha256:";

export interface AwsKmsEd25519Operations {
  getPublicKey(keyId: string): Promise<{
    keySpec?: string;
    keyUsage?: string;
    publicKey?: Uint8Array;
    signingAlgorithms?: readonly string[];
  }>;
  sign(keyId: string, message: Uint8Array): Promise<{
    signature?: Uint8Array;
    signingAlgorithm?: string;
  }>;
}

export interface AwsKmsEd25519EvidenceManifestIntegrityOptions {
  endpoint?: string;
  keyId?: string;
  legacyDirectVerificationPublicKeys?: Record<
    string,
    string | Uint8Array
  >;
  maxAttempts?: number;
  observer?: CryptographicOperationObserver;
  operations?: AwsKmsEd25519Operations;
  region?: string;
  verificationPublicKeys?: Record<string, string | Uint8Array>;
}

type VerificationEntry = {
  algorithm: "ed25519" | "ed25519-sha256";
  publicKey: KeyObject;
};

/**
 * Keeps the private key inside AWS KMS. Because KMS RAW signing accepts at
 * most 4 KiB, it signs a domain-separated SHA-256 commitment instead of the
 * potentially large manifest itself. The distinct algorithm identifier keeps
 * this construction separate from legacy direct Ed25519 manifest signatures.
 */
export class AwsKmsEd25519EvidenceManifestIntegrity
  implements EvidenceManifestIntegrityService
{
  private readonly verificationKeys = new Map<string, VerificationEntry>();

  private constructor(
    private readonly kmsKeyId: string,
    private readonly keyId: string,
    private readonly operations: AwsKmsEd25519Operations,
    private readonly observer: CryptographicOperationObserver | undefined,
    activePublicKey: KeyObject,
    options: AwsKmsEd25519EvidenceManifestIntegrityOptions,
  ) {
    this.verificationKeys.set(this.keyId, {
      algorithm: "ed25519-sha256",
      publicKey: activePublicKey,
    });
    this.addVerificationKeys(
      options.verificationPublicKeys,
      "ed25519-sha256",
    );
    this.addVerificationKeys(
      options.legacyDirectVerificationPublicKeys,
      "ed25519",
    );
  }

  static async create(
    kmsKeyId: string,
    options: AwsKmsEd25519EvidenceManifestIntegrityOptions = {},
  ): Promise<AwsKmsEd25519EvidenceManifestIntegrity> {
    const normalizedKmsKeyId = requiredValue(
      kmsKeyId,
      2_048,
      "AWS KMS 증거 서명 키 ID가 올바르지 않습니다.",
    );
    const keyId = requiredValue(
      options.keyId ?? "evidence-kms-ed25519-v1",
      200,
      "증거 manifest 검증 키 ID가 올바르지 않습니다.",
    );
    const operations =
      options.operations ?? new AwsSdkKmsEd25519Operations(options);
    const startedAt = performance.now();
    let result: Awaited<ReturnType<AwsKmsEd25519Operations["getPublicKey"]>>;
    let activePublicKey: KeyObject;
    try {
      result = await operations.getPublicKey(normalizedKmsKeyId);
      if (
        result.keySpec !== KEY_SPEC ||
        result.keyUsage !== "SIGN_VERIFY" ||
        !result.signingAlgorithms?.includes(SIGNING_ALGORITHM) ||
        !result.publicKey
      ) {
        const error = new Error(
          "AWS KMS 증거 서명 키는 ECC_NIST_EDWARDS25519, SIGN_VERIFY, ED25519_SHA_512 조합이어야 합니다.",
        );
        error.name = "InvalidKmsSigningKeyConfiguration";
        throw error;
      }
      activePublicKey = requireEd25519PublicKey(result.publicKey, true);
      recordObservation(options.observer, {
        durationMs: performance.now() - startedAt,
        operation: "kms_get_public_key",
        outcome: "succeeded",
      });
    } catch (error) {
      recordObservation(options.observer, {
        durationMs: performance.now() - startedAt,
        failureCode: failureCode(error),
        operation: "kms_get_public_key",
        outcome: "failed",
      });
      throw error;
    }
    return new AwsKmsEd25519EvidenceManifestIntegrity(
      normalizedKmsKeyId,
      keyId,
      operations,
      options.observer,
      activePublicKey,
      options,
    );
  }

  async seal(
    manifest: EvidenceManifest,
  ): Promise<EvidenceManifestIntegrity> {
    const manifestSha256 = manifestDigest(manifest);
    const startedAt = performance.now();
    let result: Awaited<ReturnType<AwsKmsEd25519Operations["sign"]>>;
    try {
      result = await this.operations.sign(
        this.kmsKeyId,
        digestSigningPayload(manifestSha256),
      );
      if (
        result.signingAlgorithm !== SIGNING_ALGORITHM ||
        result.signature?.byteLength !== 64
      ) {
        const error = new Error(
          "AWS KMS가 올바른 Ed25519 증거 서명을 반환하지 않았습니다.",
        );
        error.name = "InvalidKmsSignatureResponse";
        throw error;
      }
      recordObservation(this.observer, {
        durationMs: performance.now() - startedAt,
        operation: "kms_sign",
        outcome: "succeeded",
      });
    } catch (error) {
      recordObservation(this.observer, {
        durationMs: performance.now() - startedAt,
        failureCode: failureCode(error),
        operation: "kms_sign",
        outcome: "failed",
      });
      throw error;
    }

    return {
      algorithm: "ed25519-sha256",
      keyId: this.keyId,
      manifestSha256,
      signature: Buffer.from(result.signature).toString("base64url"),
    };
  }

  verificationKey(
    keyId: string,
  ): EvidenceManifestVerificationKeyResponse | null {
    const entry = this.verificationKeys.get(keyId);
    if (!entry) return null;

    const exported = entry.publicKey.export({ format: "jwk" });
    if (
      exported.kty !== "OKP" ||
      exported.crv !== "Ed25519" ||
      typeof exported.x !== "string"
    ) {
      throw new Error("Ed25519 공개 검증 키를 JWK로 내보내지 못했습니다.");
    }
    return {
      algorithm: entry.algorithm,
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
      (integrity.algorithm !== "ed25519-sha256" &&
        integrity.algorithm !== "ed25519") ||
      !/^[a-f0-9]{64}$/u.test(integrity.manifestSha256) ||
      !/^[A-Za-z0-9_-]{86}$/u.test(integrity.signature)
    ) {
      return false;
    }
    const entry = this.verificationKeys.get(integrity.keyId);
    if (!entry || entry.algorithm !== integrity.algorithm) return false;

    const actualDigest = manifestDigest(manifest);
    if (actualDigest !== integrity.manifestSha256) return false;
    const signedPayload =
      integrity.algorithm === "ed25519-sha256"
        ? digestSigningPayload(actualDigest)
        : canonicalizeEvidenceManifest(manifest);

    return verify(
      null,
      signedPayload,
      entry.publicKey,
      Buffer.from(integrity.signature, "base64url"),
    );
  }

  private addVerificationKeys(
    keys: Record<string, string | Uint8Array> | undefined,
    algorithm: VerificationEntry["algorithm"],
  ): void {
    for (const [rawKeyId, publicKey] of Object.entries(keys ?? {})) {
      const keyId = requiredValue(
        rawKeyId,
        200,
        "증거 manifest 검증 키 ID가 올바르지 않습니다.",
      );
      if (this.verificationKeys.has(keyId)) {
        throw new Error("증거 manifest 검증 키 ID는 중복될 수 없습니다.");
      }
      this.verificationKeys.set(keyId, {
        algorithm,
        publicKey: requireEd25519PublicKey(publicKey),
      });
    }
  }
}

class AwsSdkKmsEd25519Operations implements AwsKmsEd25519Operations {
  private readonly client: KMSClient;

  constructor(options: AwsKmsEd25519EvidenceManifestIntegrityOptions) {
    this.client = new KMSClient({
      ...(options.endpoint ? { endpoint: options.endpoint } : {}),
      ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
      ...(options.region ? { region: options.region } : {}),
    });
  }

  async getPublicKey(keyId: string) {
    const result = await this.client.send(
      new GetPublicKeyCommand({ KeyId: keyId }),
    );
    return {
      ...(result.KeySpec ? { keySpec: result.KeySpec } : {}),
      ...(result.KeyUsage ? { keyUsage: result.KeyUsage } : {}),
      ...(result.PublicKey ? { publicKey: result.PublicKey } : {}),
      ...(result.SigningAlgorithms
        ? { signingAlgorithms: result.SigningAlgorithms }
        : {}),
    };
  }

  async sign(keyId: string, message: Uint8Array) {
    const result = await this.client.send(
      new SignCommand({
        KeyId: keyId,
        Message: message,
        MessageType: "RAW",
        SigningAlgorithm: SIGNING_ALGORITHM,
      }),
    );
    return {
      ...(result.Signature ? { signature: result.Signature } : {}),
      ...(result.SigningAlgorithm
        ? { signingAlgorithm: result.SigningAlgorithm }
        : {}),
    };
  }
}

function manifestDigest(manifest: EvidenceManifest): string {
  return createHash("sha256")
    .update(canonicalizeEvidenceManifest(manifest))
    .digest("hex");
}

function digestSigningPayload(manifestSha256: string): Uint8Array {
  return Buffer.from(`${SIGNING_PAYLOAD_PREFIX}${manifestSha256}`, "ascii");
}

function requireEd25519PublicKey(
  value: string | Uint8Array,
  isDer = false,
): KeyObject {
  const key = isDer
    ? createPublicKey({
        format: "der",
        key: Buffer.from(value),
        type: "spki",
      })
    : createPublicKey(value);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("증거 manifest 공개 검증 키는 Ed25519 키여야 합니다.");
  }
  return key;
}

function requiredValue(
  value: string,
  maxLength: number,
  message: string,
): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) throw new Error(message);
  return normalized;
}

function recordObservation(
  observer: CryptographicOperationObserver | undefined,
  input: {
    durationMs: number;
    failureCode?: string;
    operation: "kms_get_public_key" | "kms_sign";
    outcome: "failed" | "succeeded";
  },
): void {
  try {
    observer?.record({
      at: new Date().toISOString(),
      durationMs: input.durationMs,
      ...(input.failureCode ? { failureCode: input.failureCode } : {}),
      operation: input.operation,
      outcome: input.outcome,
      service: "kms",
    });
  } catch {
    // Telemetry must never alter signing behavior.
  }
}

function failureCode(error: unknown): string {
  return error instanceof Error && error.name
    ? error.name
    : "unknown_failure";
}
