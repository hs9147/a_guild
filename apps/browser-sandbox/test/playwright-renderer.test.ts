import type { Browser, Route } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { PlaywrightScreenshotRenderer } from "../src/playwright-renderer.js";

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
]);

describe("PlaywrightScreenshotRenderer", () => {
  it("disables page code and network while bounding the screenshot", async () => {
    let routeHandler: ((route: Route) => Promise<void>) | undefined;
    const page = {
      evaluate: vi.fn(async () => 1_200),
      screenshot: vi.fn(async () => PNG),
      setContent: vi.fn(async () => undefined),
      setDefaultNavigationTimeout: vi.fn(),
      setDefaultTimeout: vi.fn(),
    };
    const context = {
      close: vi.fn(async () => undefined),
      newPage: vi.fn(async () => page),
      route: vi.fn(async (_pattern, handler) => {
        routeHandler = handler;
      }),
    };
    const browser = {
      newContext: vi.fn(async () => context),
    } as unknown as Browser;
    const renderer = new PlaywrightScreenshotRenderer(browser, {
      maxPageHeight: 1_000,
      viewportHeight: 600,
      viewportWidth: 800,
    });

    await expect(
      renderer.render(
        "text/html",
        new TextEncoder().encode("<html><script>bad()</script></html>"),
      ),
    ).resolves.toEqual({
      browserRenderer: "playwright-chromium-1.61.1-inline-v1",
      bytes: Uint8Array.from(PNG),
      height: 1_000,
      width: 800,
    });
    expect(browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({
        javaScriptEnabled: false,
        serviceWorkers: "block",
        viewport: { height: 600, width: 800 },
      }),
    );
    expect(context.route).toHaveBeenCalledWith(
      "**/*",
      expect.any(Function),
    );
    const abort = vi.fn(async () => undefined);
    await routeHandler!({ abort } as unknown as Route);
    expect(abort).toHaveBeenCalledWith("blockedbyclient");
    expect(page.screenshot).toHaveBeenCalledWith(
      expect.objectContaining({
        clip: { height: 1_000, width: 800, x: 0, y: 0 },
        type: "png",
      }),
    );
    expect(context.close).toHaveBeenCalledOnce();
  });

  it("rejects invalid UTF-8 before creating a browser context", async () => {
    const browser = {
      newContext: vi.fn(),
    } as unknown as Browser;
    const renderer = new PlaywrightScreenshotRenderer(browser);

    await expect(
      renderer.render("text/html", Uint8Array.from([0xc3, 0x28])),
    ).rejects.toMatchObject({
      code: "browser_invalid_html_encoding",
    });
    expect(browser.newContext).not.toHaveBeenCalled();
  });
});
