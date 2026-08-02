import type { LicenseDocumentRenderInput } from "../model/license-document.js";

export interface LicensePdfRenderer {
  readonly rendererVersion: string;
  render(document: LicenseDocumentRenderInput): Promise<Uint8Array>;
}
