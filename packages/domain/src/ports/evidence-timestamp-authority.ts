import { createHash } from "node:crypto";

import type {
  EvidenceManifestIntegrity,
  EvidenceTimestampProof,
} from "@artist-guild/contracts";

export interface EvidenceTimestampAuthority {
  timestamp(
    commitmentSha256: string,
    requestedAt: string,
  ): Promise<EvidenceTimestampProof>;
}

export function evidenceTimestampCommitment(
  integrity: EvidenceManifestIntegrity,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      manifestSha256: integrity.manifestSha256,
      schemaVersion: 1,
      signature: integrity.signature,
      signatureAlgorithm: integrity.algorithm,
      signingKeyId: integrity.keyId,
      type: "artist-guild-evidence-manifest",
    }),
  );
}

export function evidenceTimestampCommitmentSha256(
  integrity: EvidenceManifestIntegrity,
): string {
  return createHash("sha256")
    .update(evidenceTimestampCommitment(integrity))
    .digest("hex");
}
