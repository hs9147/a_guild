import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidenceManifestVerificationKeyResponse,
} from "@artist-guild/contracts";

export interface EvidenceManifestIntegrityService {
  seal(manifest: EvidenceManifest): Promise<EvidenceManifestIntegrity>;
  verificationKey(
    keyId: string,
  ): EvidenceManifestVerificationKeyResponse | null;
  verify(
    manifest: EvidenceManifest,
    integrity: EvidenceManifestIntegrity,
  ): boolean;
}
