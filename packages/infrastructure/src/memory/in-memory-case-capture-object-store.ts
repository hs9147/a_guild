import type {
  CaseCaptureObjectStore,
  StoreCaseCaptureInput,
} from "@artist-guild/domain";

export class InMemoryCaseCaptureObjectStore
  implements CaseCaptureObjectStore
{
  private readonly objects = new Map<string, Uint8Array>();

  async store(input: StoreCaseCaptureInput): Promise<string> {
    const objectKey = caseCaptureObjectKey(input);
    this.objects.set(objectKey, Uint8Array.from(input.bytes));
    return objectKey;
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  read(objectKey: string): Uint8Array | undefined {
    const bytes = this.objects.get(objectKey);
    return bytes ? Uint8Array.from(bytes) : undefined;
  }
}

export function caseCaptureObjectKey(
  input: Pick<
    StoreCaseCaptureInput,
    "captureId" | "caseId" | "sha256" | "workspaceId"
  >,
): string {
  return [
    "case-captures",
    encodeURIComponent(input.workspaceId),
    encodeURIComponent(input.caseId),
    encodeURIComponent(input.captureId),
    `${input.sha256}.snapshot`,
  ].join("/");
}
