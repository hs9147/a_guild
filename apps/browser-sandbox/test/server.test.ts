import type {
  IncomingHttpHeaders,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import { Readable } from "node:stream";

import {
  BrowserScreenshotRenderFailure,
  type BrowserScreenshotRenderer,
} from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import { BrowserSandboxRequestHandler } from "../src/server.js";

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
]);

describe("BrowserSandboxRequestHandler", () => {
  it("returns an authenticated PNG with immutable renderer dimensions", async () => {
    const render = vi.fn(async () => ({
      browserRenderer: "playwright-chromium-1.61.1-inline-v1",
      bytes: PNG,
      height: 1200,
      width: 1440,
    }));
    const handler = new BrowserSandboxRequestHandler({
      authToken: "browser-secret",
      renderer: { render },
    });
    const response = new TestResponse();

    await handler.handle(
      request(["<html>", "증거</html>"], {
        authorization: "Bearer browser-secret",
        "content-type": "text/html; charset=utf-8",
      }),
      response.asServerResponse(),
    );

    expect(render).toHaveBeenCalledOnce();
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual(Buffer.from(PNG));
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-browser-renderer")).toBe(
      "playwright-chromium-1.61.1-inline-v1",
    );
    expect(response.headers.get("x-content-type-options")).toBe(
      "nosniff",
    );
    expect(response.headers.get("x-screenshot-height")).toBe("1200");
    expect(response.headers.get("x-screenshot-width")).toBe("1440");
  });

  it("rejects unauthorized, unsupported, and oversized inputs before rendering", async () => {
    const render = vi.fn();
    const handler = new BrowserSandboxRequestHandler({
      authToken: "browser-secret",
      maxInputBytes: 4,
      renderer: { render } as BrowserScreenshotRenderer,
    });
    const unauthorized = new TestResponse();
    const unsupported = new TestResponse();
    const oversized = new TestResponse();

    await handler.handle(
      request(["html"], {
        authorization: "Bearer wrong",
        "content-type": "text/html",
      }),
      unauthorized.asServerResponse(),
    );
    await handler.handle(
      request(["pdf"], {
        authorization: "Bearer browser-secret",
        "content-type": "application/pdf",
      }),
      unsupported.asServerResponse(),
    );
    await handler.handle(
      request(["12345"], {
        authorization: "Bearer browser-secret",
        "content-type": "text/html",
      }),
      oversized.asServerResponse(),
    );

    expect(unauthorized.statusCode).toBe(401);
    expect(unsupported.statusCode).toBe(415);
    expect(oversized.statusCode).toBe(413);
    expect(render).not.toHaveBeenCalled();
  });

  it("maps rejected HTML to a terminal-safe 422 response", async () => {
    const handler = new BrowserSandboxRequestHandler({
      renderer: {
        render: async () => {
          throw new BrowserScreenshotRenderFailure(
            "browser_invalid_html_encoding",
            "invalid",
          );
        },
      },
    });
    const response = new TestResponse();

    await handler.handle(
      request(["html"], { "content-type": "text/html" }),
      response.asServerResponse(),
    );

    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({
      error: "browser_invalid_html_encoding",
    });
  });
});

function request(
  chunks: string[],
  headers: IncomingHttpHeaders,
): IncomingMessage {
  return Object.assign(
    Readable.from(chunks.map((chunk) => Buffer.from(chunk))),
    {
      headers,
      method: "POST",
      url: "/v1/render",
    },
  ) as IncomingMessage;
}

class TestResponse {
  readonly headers = new Map<string, string>();
  statusCode = 0;
  body = Buffer.alloc(0);
  destroyed = false;
  writableEnded = false;

  asServerResponse(): ServerResponse {
    return this as unknown as ServerResponse;
  }

  end(payload?: string | Uint8Array): this {
    if (payload) this.body = Buffer.from(payload);
    this.writableEnded = true;
    return this;
  }

  json(): unknown {
    return JSON.parse(this.body.toString("utf8"));
  }

  setHeader(name: string, value: string | number): this {
    this.headers.set(name.toLowerCase(), String(value));
    return this;
  }

  writeHead(statusCode: number): this {
    this.statusCode = statusCode;
    return this;
  }
}
