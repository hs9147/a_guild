import type {
  IncomingHttpHeaders,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import { Readable } from "node:stream";

import type {
  VaultDerivativeTransformResult,
  VaultDerivativeTransformer,
} from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import { ImageSandboxRequestHandler } from "../src/server.js";

describe("ImageSandboxRequestHandler", () => {
  it("returns a streamed WebP derivative with a strict response contract", async () => {
    let received = Buffer.alloc(0);
    const handler = new ImageSandboxRequestHandler({
      authToken: "sandbox-secret",
      transformers: [transformer(async (_contentType, source) => {
        for await (const chunk of source) {
          received = Buffer.concat([received, Buffer.from(chunk)]);
        }

        return derivative();
      })],
    });
    const response = new TestResponse();

    await handler.handle(
      request(["png-", "source"], {
        authorization: "Bearer sandbox-secret",
        "content-type": "image/png",
      }),
      response.asServerResponse(),
    );

    expect(received.toString("utf8")).toBe("png-source");
    expect(response.statusCode).toBe(200);
    expect(response.body.toString("utf8")).toBe("webp-output");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("x-content-type-options")).toBe(
      "nosniff",
    );
    expect(response.headers.get("x-derivative-height")).toBe("600");
    expect(response.headers.get("x-derivative-processor")).toBe(
      "sharp-container-v1",
    );
    expect(response.headers.get("x-derivative-width")).toBe("800");
  });

  it("rejects unauthorized and unsupported requests before decoding", async () => {
    const transform = vi.fn();
    const handler = new ImageSandboxRequestHandler({
      authToken: "sandbox-secret",
      transformers: [transformer(transform)],
    });
    const unauthorized = new TestResponse();
    const unsupported = new TestResponse();

    await handler.handle(
      request(["source"], {
        authorization: "Bearer wrong",
        "content-type": "image/png",
      }),
      unauthorized.asServerResponse(),
    );
    await handler.handle(
      request(["source"], {
        authorization: "Bearer sandbox-secret",
        "content-type": "application/pdf",
      }),
      unsupported.asServerResponse(),
    );

    expect(unauthorized.statusCode).toBe(401);
    expect(unsupported.statusCode).toBe(415);
    expect(transform).not.toHaveBeenCalled();
  });

  it("enforces the decoder concurrency limit", async () => {
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handler = new ImageSandboxRequestHandler({
      maxConcurrency: 1,
      transformers: [transformer(async () => {
        await waiting;
        return derivative();
      })],
    });
    const first = new TestResponse();
    const overloaded = new TestResponse();
    const firstRequest = handler.handle(
      request(["source"], {
        "content-type": "image/png",
      }),
      first.asServerResponse(),
    );

    await Promise.resolve();
    await handler.handle(
      request(["source"], {
        "content-type": "image/png",
      }),
      overloaded.asServerResponse(),
    );
    release?.();
    await firstRequest;

    expect(first.statusCode).toBe(200);
    expect(overloaded.statusCode).toBe(503);
    expect(overloaded.headers.get("retry-after")).toBe("1");
  });

  it("exposes health and hides decoder failures", async () => {
    const onError = vi.fn();
    const handler = new ImageSandboxRequestHandler({
      authToken: "sandbox-secret",
      maxConcurrency: 2,
      onError,
      transformers: [transformer(async () => {
        throw new Error("native decoder internals");
      })],
    });
    const health = new TestResponse();
    const failed = new TestResponse();

    await handler.handle(
      request([], {}, "GET", "/health"),
      health.asServerResponse(),
    );
    await handler.handle(
      request(["source"], {
        authorization: "Bearer sandbox-secret",
        "content-type": "image/png",
      }),
      failed.asServerResponse(),
    );

    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({
      activeRequests: 0,
      maxConcurrency: 2,
      status: "ok",
    });
    expect(failed.statusCode).toBe(500);
    expect(failed.json()).toEqual({
      error: "derivation_failed",
    });
    expect(onError).toHaveBeenCalledOnce();
  });

  it("maps PDF renderer identity to the container contract", async () => {
    const handler = new ImageSandboxRequestHandler({
      transformers: [
        {
          supports: (contentType) => contentType === "application/pdf",
          transform: async () => ({
            ...derivative(),
            processor: "pdfjs-webp-v1",
          }),
        },
      ],
    });
    const response = new TestResponse();

    await handler.handle(
      request(["pdf-source"], {
        "content-type": "application/pdf",
      }),
      response.asServerResponse(),
    );

    expect(response.statusCode).toBe(200);
    expect(response.headers.get("x-derivative-processor")).toBe(
      "pdfjs-container-v1",
    );
  });

  it("maps PSD identity and returns 204 for a declined composite", async () => {
    const rendered = new ImageSandboxRequestHandler({
      transformers: [
        {
          supports: (contentType) =>
            contentType === "image/vnd.adobe.photoshop",
          transform: async () => ({
            ...derivative(),
            processor: "psd-composite-webp-v1",
          }),
        },
      ],
    });
    const declined = new ImageSandboxRequestHandler({
      transformers: [
        {
          supports: (contentType) =>
            contentType === "image/vnd.adobe.photoshop",
          transform: async () => null,
        },
      ],
    });
    const renderedResponse = new TestResponse();
    const declinedResponse = new TestResponse();
    const headers = {
      "content-type": "image/vnd.adobe.photoshop",
    };

    await rendered.handle(
      request(["psd-source"], headers),
      renderedResponse.asServerResponse(),
    );
    await declined.handle(
      request(["psd-source"], headers),
      declinedResponse.asServerResponse(),
    );

    expect(renderedResponse.statusCode).toBe(200);
    expect(
      renderedResponse.headers.get("x-derivative-processor"),
    ).toBe("psd-container-v1");
    expect(declinedResponse.statusCode).toBe(204);
    expect(declinedResponse.body.byteLength).toBe(0);
  });
});

function transformer(
  transform: (
    contentType: string,
    source: AsyncIterable<Uint8Array>,
  ) => Promise<VaultDerivativeTransformResult | null>,
): VaultDerivativeTransformer {
  return {
    supports: (contentType) =>
      [
        "image/jpeg",
        "image/png",
        "image/tiff",
        "image/webp",
      ].includes(contentType),
    transform,
  };
}

function derivative(): VaultDerivativeTransformResult {
  return {
    body: Uint8Array.from(Buffer.from("webp-output")),
    contentType: "image/webp",
    height: 600,
    processor: "sharp-webp-v1",
    width: 800,
  };
}

function request(
  chunks: string[],
  headers: IncomingHttpHeaders,
  method = "POST",
  url = "/v1/derive",
): IncomingMessage {
  return Object.assign(
    Readable.from(chunks.map((chunk) => Buffer.from(chunk))),
    {
      headers,
      method,
      url,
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
    if (payload) {
      this.body = Buffer.concat([
        this.body,
        typeof payload === "string"
          ? Buffer.from(payload)
          : Buffer.from(payload),
      ]);
    }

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
