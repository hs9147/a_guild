import { afterEach, describe, expect, it, vi } from "vitest";

import { BrowserSandboxScreenshotRenderer } from "../src/index.js";

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
]);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BrowserSandboxScreenshotRenderer", () => {
  it("streams HTML and validates the authenticated PNG response contract", async () => {
    let received = Buffer.alloc(0);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (
          _input: string | URL | Request,
          request?: RequestInit,
        ) => {
          const headers = new Headers(request?.headers);
          expect(headers.get("authorization")).toBe(
            "Bearer browser-secret",
          );
          expect(headers.get("accept")).toBe("image/png");
          expect(headers.get("content-type")).toBe(
            "text/html; charset=utf-8",
          );
          received = Buffer.from(
            await new Response(request?.body).arrayBuffer(),
          );
          return new Response(PNG, {
            headers: {
              "content-type": "image/png",
              "x-browser-renderer": "playwright-chromium-1.61.1",
              "x-screenshot-height": "1200",
              "x-screenshot-width": "1440",
            },
          });
        },
      ),
    );
    const renderer = new BrowserSandboxScreenshotRenderer(
      "http://browser-sandbox/v1/render",
      { authToken: "browser-secret" },
    );
    const html = new TextEncoder().encode("<html>증거</html>");

    await expect(renderer.render("text/html", html)).resolves.toEqual({
      browserRenderer: "playwright-chromium-1.61.1",
      bytes: Uint8Array.from(PNG),
      height: 1200,
      width: 1440,
    });
    expect(received).toEqual(Buffer.from(html));
  });

  it("rejects malformed and oversized sandbox responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("not-png", {
          headers: {
            "content-type": "image/png",
            "x-browser-renderer": "playwright-chromium-1.61.1",
            "x-screenshot-height": "10",
            "x-screenshot-width": "10",
          },
        }),
      ),
    );
    await expect(
      new BrowserSandboxScreenshotRenderer(
        "http://browser-sandbox/v1/render",
      ).render("text/html", new Uint8Array([1])),
    ).rejects.toThrow("PNG signature");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(Buffer.concat([PNG, Buffer.alloc(128)]), {
          headers: {
            "content-type": "image/png",
            "x-browser-renderer": "playwright-chromium-1.61.1",
            "x-screenshot-height": "10",
            "x-screenshot-width": "10",
          },
        }),
      ),
    );
    await expect(
      new BrowserSandboxScreenshotRenderer(
        "http://browser-sandbox/v1/render",
        { maxResponseBytes: 64 },
      ).render("text/html", new Uint8Array([1])),
    ).rejects.toThrow("응답 크기");
  });
});
