import {
  BrowserScreenshotRenderFailure,
  WebCaptureFailure,
  type BrowserScreenshotRenderer,
  type WebCaptureProvider,
  type WebCaptureResult,
} from "@artist-guild/domain";

const RENDERABLE_CONTENT_TYPES = new Set([
  "application/xhtml+xml",
  "text/html",
]);

export class BrowserScreenshotWebCaptureProvider
  implements WebCaptureProvider
{
  constructor(
    private readonly snapshotProvider: WebCaptureProvider,
    private readonly renderer: BrowserScreenshotRenderer,
  ) {}

  async capture(sourceUrl: string): Promise<WebCaptureResult> {
    const snapshot = await this.snapshotProvider.capture(sourceUrl);

    if (!RENDERABLE_CONTENT_TYPES.has(snapshot.contentType)) {
      throw new WebCaptureFailure(
        "browser_capture_unsupported_content_type",
        "브라우저 스크린샷은 HTML·XHTML 응답만 렌더링할 수 있습니다.",
      );
    }

    let rendered;
    try {
      rendered = await this.renderer.render(
        snapshot.contentType as "application/xhtml+xml" | "text/html",
        snapshot.bytes,
      );
    } catch (error) {
      if (error instanceof BrowserScreenshotRenderFailure) {
        throw new WebCaptureFailure(error.code, error.message);
      }
      throw error;
    }

    return {
      browserRenderer: rendered.browserRenderer,
      bytes: rendered.bytes,
      contentType: "image/png",
      finalUrl: snapshot.finalUrl,
      httpStatus: snapshot.httpStatus,
      screenshotHeight: rendered.height,
      screenshotWidth: rendered.width,
    };
  }
}
