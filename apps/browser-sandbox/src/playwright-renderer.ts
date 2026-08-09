import {
  BrowserScreenshotRenderFailure,
  type BrowserScreenshotRenderer,
  type BrowserScreenshotRenderResult,
} from "@artist-guild/domain";
import type { Browser } from "playwright-core";

export interface PlaywrightScreenshotRendererOptions {
  maxInputBytes?: number;
  maxOutputBytes?: number;
  maxPageHeight?: number;
  rendererId?: string;
  timeoutMs?: number;
  viewportHeight?: number;
  viewportWidth?: number;
}

export class PlaywrightScreenshotRenderer
  implements BrowserScreenshotRenderer
{
  private readonly maxInputBytes: number;
  private readonly maxOutputBytes: number;
  private readonly maxPageHeight: number;
  private readonly rendererId: string;
  private readonly timeoutMs: number;
  private readonly viewportHeight: number;
  private readonly viewportWidth: number;

  constructor(
    private readonly browser: Browser,
    options: PlaywrightScreenshotRendererOptions = {},
  ) {
    this.maxInputBytes = integerInRange(
      options.maxInputBytes,
      2 * 1024 * 1024,
      1,
      10 * 1024 * 1024,
      "Browser sandbox HTML 크기",
    );
    this.maxOutputBytes = integerInRange(
      options.maxOutputBytes,
      16 * 1024 * 1024,
      1,
      64 * 1024 * 1024,
      "Browser sandbox PNG 크기",
    );
    this.maxPageHeight = integerInRange(
      options.maxPageHeight,
      10_000,
      480,
      20_000,
      "Browser sandbox 페이지 높이",
    );
    this.timeoutMs = integerInRange(
      options.timeoutMs,
      20_000,
      1_000,
      60_000,
      "Browser sandbox 렌더링 timeout",
    );
    this.viewportHeight = integerInRange(
      options.viewportHeight,
      900,
      480,
      2_160,
      "Browser sandbox viewport 높이",
    );
    this.viewportWidth = integerInRange(
      options.viewportWidth,
      1_440,
      640,
      3_840,
      "Browser sandbox viewport 너비",
    );
    this.rendererId = rendererId(options.rendererId);
  }

  async render(
    contentType: "application/xhtml+xml" | "text/html",
    source: Uint8Array,
  ): Promise<BrowserScreenshotRenderResult> {
    if (
      contentType !== "text/html" &&
      contentType !== "application/xhtml+xml"
    ) {
      throw new BrowserScreenshotRenderFailure(
        "browser_capture_unsupported_content_type",
        "Browser sandbox는 HTML·XHTML만 렌더링할 수 있습니다.",
      );
    }
    if (source.byteLength < 1 || source.byteLength > this.maxInputBytes) {
      throw new BrowserScreenshotRenderFailure(
        "browser_input_too_large",
        "Browser sandbox HTML 크기가 허용 범위를 벗어났습니다.",
      );
    }

    let html: string;
    try {
      html = new TextDecoder("utf-8", { fatal: true }).decode(source);
    } catch {
      throw new BrowserScreenshotRenderFailure(
        "browser_invalid_html_encoding",
        "Browser sandbox HTML은 올바른 UTF-8이어야 합니다.",
      );
    }

    const context = await this.browser.newContext({
      acceptDownloads: false,
      colorScheme: "light",
      deviceScaleFactor: 1,
      javaScriptEnabled: false,
      locale: "ko-KR",
      serviceWorkers: "block",
      viewport: {
        height: this.viewportHeight,
        width: this.viewportWidth,
      },
    });

    try {
      await context.route("**/*", async (route) => {
        await route.abort("blockedbyclient");
      });
      const page = await context.newPage();
      page.setDefaultNavigationTimeout(this.timeoutMs);
      page.setDefaultTimeout(this.timeoutMs);

      try {
        await page.setContent(html, {
          timeout: this.timeoutMs,
          waitUntil: "domcontentloaded",
        });
      } catch (error) {
        throw new BrowserScreenshotRenderFailure(
          "browser_render_rejected",
          "격리 브라우저가 HTML 문서를 렌더링하지 못했습니다.",
          { cause: error },
        );
      }

      const documentHeight = await page.evaluate(() =>
        Math.max(
          document.documentElement.scrollHeight,
          document.documentElement.offsetHeight,
          document.body?.scrollHeight ?? 0,
          document.body?.offsetHeight ?? 0,
        ),
      );
      const height = Math.min(
        this.maxPageHeight,
        Math.max(this.viewportHeight, Math.ceil(documentHeight)),
      );
      const screenshot = await page.screenshot({
        animations: "disabled",
        caret: "hide",
        clip: {
          height,
          width: this.viewportWidth,
          x: 0,
          y: 0,
        },
        scale: "css",
        timeout: this.timeoutMs,
        type: "png",
      });
      if (
        screenshot.byteLength < 1 ||
        screenshot.byteLength > this.maxOutputBytes
      ) {
        throw new BrowserScreenshotRenderFailure(
          "browser_output_too_large",
          "Browser sandbox PNG 크기가 허용 범위를 벗어났습니다.",
        );
      }
      return {
        browserRenderer: this.rendererId,
        bytes: Uint8Array.from(screenshot),
        height,
        width: this.viewportWidth,
      };
    } finally {
      await context.close();
    }
  }
}

function integerInRange(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  name: string,
): number {
  const resolved = value ?? fallback;
  if (
    !Number.isSafeInteger(resolved) ||
    resolved < minimum ||
    resolved > maximum
  ) {
    throw new Error(
      `${name}는 ${minimum}~${maximum} 범위의 정수여야 합니다.`,
    );
  }
  return resolved;
}

function rendererId(value: string | undefined): string {
  const resolved =
    value?.trim() || "playwright-chromium-1.61.1-inline-v1";
  if (!/^[A-Za-z0-9._-]{1,200}$/u.test(resolved)) {
    throw new Error("Browser sandbox renderer ID가 올바르지 않습니다.");
  }
  return resolved;
}
