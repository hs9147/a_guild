export interface EvidenceArchiveEntry {
  openBody(): Promise<AsyncIterable<Uint8Array>>;
  path: string;
  sizeBytes: number;
}

export interface EvidenceArchiveRenderer {
  render(entries: readonly EvidenceArchiveEntry[]): AsyncIterable<Uint8Array>;
}
