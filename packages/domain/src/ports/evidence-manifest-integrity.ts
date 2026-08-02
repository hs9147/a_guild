import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
} from "@artist-guild/contracts";

export interface EvidenceManifestIntegrityService {
  seal(manifest: EvidenceManifest): EvidenceManifestIntegrity;
  verify(
    manifest: EvidenceManifest,
    integrity: EvidenceManifestIntegrity,
  ): boolean;
}
