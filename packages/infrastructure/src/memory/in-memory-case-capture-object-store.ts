import type {
  CaseCaptureMaintenanceObjectStore,
  StoreCaseCaptureInput,
} from "@artist-guild/domain";

export class InMemoryCaseCaptureObjectStore
  implements CaseCaptureMaintenanceObjectStore
{
  private readonly objects = new Map<string, Uint8Array>();
  private readonly modifiedAt = new Map<string, string>();

  async store(input: StoreCaseCaptureInput): Promise<string> {
    const objectKey = caseCaptureObjectKey(input);
    this.objects.set(objectKey, Uint8Array.from(input.bytes));
    this.modifiedAt.set(objectKey, new Date().toISOString());
    return objectKey;
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
    this.modifiedAt.delete(objectKey);
  }

  async listCandidates(input: { cursor?: string; limit: number }) {
    const keys = [...this.objects.keys()].sort();
    const nextIndex = input.cursor
      ? keys.findIndex((key) => key > input.cursor!)
      : 0;
    const start = nextIndex < 0 ? keys.length : nextIndex;
    const items = keys.slice(start, start + input.limit).map((objectKey) => ({
      lastModifiedAt:
        this.modifiedAt.get(objectKey) ?? new Date(0).toISOString(),
      objectKey,
      sizeBytes: this.objects.get(objectKey)?.byteLength ?? 0,
    }));
    const last = items.at(-1)?.objectKey;
    return {
      items,
      ...(start + items.length < keys.length && last
        ? { nextCursor: last }
        : {}),
    };
  }

  read(objectKey: string): Uint8Array | undefined {
    const bytes = this.objects.get(objectKey);
    return bytes ? Uint8Array.from(bytes) : undefined;
  }
}

export function caseCaptureObjectKey(
  input: Pick<
    StoreCaseCaptureInput,
    "artifactKind" | "captureId" | "caseId" | "sha256" | "workspaceId"
  >,
): string {
  const leaf = input.artifactKind
    ? `${input.artifactKind}-${input.sha256}.${{
        dom: "html",
        pdf: "pdf",
        response_headers: "headers.json",
        screenshot: "png",
        snapshot: "snapshot",
      }[input.artifactKind]}`
    : `${input.sha256}.snapshot`;
  return [
    "case-captures",
    encodeURIComponent(input.workspaceId),
    encodeURIComponent(input.caseId),
    encodeURIComponent(input.captureId),
    leaf,
  ].join("/");
}
