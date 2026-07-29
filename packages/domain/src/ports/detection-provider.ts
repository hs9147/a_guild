import type {
  DetectionMatchType,
} from "@artist-guild/contracts";

export interface DetectionProviderAsset {
  body: AsyncIterable<Uint8Array>;
  contentType: string;
}

export interface DetectionProviderAssetDescriptor {
  contentType: string;
  sizeBytes: number;
}

export interface DetectionProviderMatch {
  detectedAt?: string;
  imageUrl?: string;
  matchType: DetectionMatchType;
  providerResultId?: string;
  providerScore?: number;
  sourceUrl: string;
}

export interface DetectionProvider {
  readonly id: string;
  supports(asset: DetectionProviderAssetDescriptor): boolean;
  search(
    asset: DetectionProviderAsset,
  ): Promise<readonly DetectionProviderMatch[]>;
}
