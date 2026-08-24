import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidenceManifestVerificationKeyResponse,
} from "@artist-guild/contracts";
import type { EvidenceManifestIntegrityService } from "@artist-guild/domain";

export class EvidenceManifestIntegrityKeyRing
  implements EvidenceManifestIntegrityService
{
  private readonly verifiers: readonly EvidenceManifestIntegrityService[];

  constructor(
    private readonly active: EvidenceManifestIntegrityService,
    verificationServices: readonly EvidenceManifestIntegrityService[] = [],
  ) {
    this.verifiers = [active, ...verificationServices];
  }

  seal(manifest: EvidenceManifest): Promise<EvidenceManifestIntegrity> {
    return this.active.seal(manifest);
  }

  verificationKey(
    keyId: string,
  ): EvidenceManifestVerificationKeyResponse | null {
    for (const verifier of this.verifiers) {
      const key = verifier.verificationKey(keyId);
      if (key) return key;
    }
    return null;
  }

  verify(
    manifest: EvidenceManifest,
    integrity: EvidenceManifestIntegrity,
  ): boolean {
    return this.verifiers.some((verifier) =>
      verifier.verify(manifest, integrity),
    );
  }
}
