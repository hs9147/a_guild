export interface VaultDerivativeTransformResult {
  body: Uint8Array;
  contentType: string;
  height: number;
  processor: string;
  width: number;
}

export interface VaultDerivativeTransformer {
  supports(contentType: string): boolean;
  transform(
    contentType: string,
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultDerivativeTransformResult | null>;
}
