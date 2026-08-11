import type { CaseCaptureType } from "@artist-guild/contracts";

export interface WebCaptureResult {
  browserRenderer?: string;
  bytes: Uint8Array;
  contentType: string;
  finalUrl: string;
  httpStatus: number;
  screenshotHeight?: number;
  screenshotWidth?: number;
}

export interface WebCaptureProvider {
  capture(sourceUrl: string): Promise<WebCaptureResult>;
}

export interface StoreCaseCaptureInput {
  bytes: Uint8Array;
  captureId: string;
  caseId: string;
  captureType: CaseCaptureType;
  contentType: string;
  sha256: string;
  workspaceId: string;
}

export interface CaseCaptureObjectStore {
  store(input: StoreCaseCaptureInput): Promise<string>;
}

export interface BrowserScreenshotRenderResult {
  browserRenderer: string;
  bytes: Uint8Array;
  height: number;
  width: number;
}

export interface BrowserScreenshotRenderer {
  render(
    contentType: "application/xhtml+xml" | "text/html",
    source: Uint8Array,
  ): Promise<BrowserScreenshotRenderResult>;
}

export class BrowserScreenshotRenderFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "BrowserScreenshotRenderFailure";
  }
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
