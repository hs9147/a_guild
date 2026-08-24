import type {
  CaseCaptureArtifactKind,
  CaseCaptureType,
} from "@artist-guild/contracts";

export interface WebCaptureArtifact {
  bytes: Uint8Array;
  contentType: string;
  kind: Exclude<CaseCaptureArtifactKind, "screenshot" | "snapshot">;
}

export interface WebCaptureResult {
  artifacts?: WebCaptureArtifact[];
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

export interface ApprovedLivePageCaptureProvider {
  capture(input: {
    sessionSecretReference: string;
    sourceUrl: string;
  }): Promise<WebCaptureResult>;
}

export interface StoreCaseCaptureInput {
  artifactKind?: CaseCaptureArtifactKind;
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

export interface CaseCaptureObjectCandidate {
  lastModifiedAt: string;
  objectKey: string;
  sizeBytes: number;
}

export interface CaseCaptureObjectCandidatePage {
  items: CaseCaptureObjectCandidate[];
  nextCursor?: string;
}

export interface CaseCaptureMaintenanceObjectStore
  extends CaseCaptureObjectStore {
  deleteObject(objectKey: string): Promise<void>;
  listCandidates(input: {
    cursor?: string;
    limit: number;
  }): Promise<CaseCaptureObjectCandidatePage>;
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
