import type { EvidencePackageResponse } from "@artist-guild/contracts";

export interface EvidencePdfRenderer {
  render(evidencePackage: EvidencePackageResponse): Promise<Uint8Array>;
}
