export interface WebCaptureResult {
  bytes: Uint8Array;
  contentType: string;
  finalUrl: string;
  httpStatus: number;
}

export interface WebCaptureProvider {
  capture(sourceUrl: string): Promise<WebCaptureResult>;
}

export interface StoreCaseCaptureInput {
  bytes: Uint8Array;
  captureId: string;
  caseId: string;
  contentType: string;
  sha256: string;
  workspaceId: string;
}

export interface CaseCaptureObjectStore {
  store(input: StoreCaseCaptureInput): Promise<string>;
}

export class WebCaptureFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WebCaptureFailure";
  }
}
