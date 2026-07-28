import { Readable } from "node:stream";
import type {
  IncomingHttpHeaders,
  IncomingMessage,
  ServerResponse,
} from "node:http";

import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import { PdfSandboxRequestHandler } from "../src/server.js";

describe("PdfSandboxRequestHandler", () => {
  it("validates a streamed PDF and returns security headers", async () => {
    let received = Buffer.alloc(0);
    const handler = new PdfSandboxRequestHandler({
      authToken: "sandbox-secret",
      validator: validator(async (source) => {
        for await (const chunk of source) {
          received = Buffer.concat([received, Buffer.from(chunk)]);
        }

        return {
          validator: "pdfjs-sandbox-v1",
          verdict: "valid",
        };
      }),
    });
    const response = new TestResponse();

    await handler.handle(
      request(["%PDF", "-test"], {
        authorization: "Bearer sandbox-secret",
        "content-type": "application/pdf",
      }),
      response.asServerResponse(),
    );

    expect(received.toString("utf8")).toBe("%PDF-test");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      validator: "pdfjs-sandbox-v1",
      verdict: "valid",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe(
      "nosniff",
    );
  });

  it("rejects unauthorized and unsupported requests before parsing", async () => {
    const validate = vi.fn();
    const handler = new PdfSandboxRequestHandler({
      authToken: "sandbox-secret",
      validator: validator(validate),
    });
    const unauthorized = new TestResponse();
    const unsupported = new TestResponse();

    await handler.handle(
      request(["%PDF"], {
        authorization: "Bearer wrong",
        "content-type": "application/pdf",
      }),
      unauthorized.asServerResponse(),
    );
    await handler.handle(
      request(["%PDF"], {
        authorization: "Bearer sandbox-secret",
        "content-type": "text/plain",
      }),
      unsupported.asServerResponse(),
    );

    expect(unauthorized.statusCode).toBe(401);
    expect(unsupported.statusCode).toBe(415);
    expect(validate).not.toHaveBeenCalled();
  });

  it("enforces the parser concurrency limit", async () => {
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handler = new PdfSandboxRequestHandler({
      maxConcurrency: 1,
      validator: validator(async () => {
        await waiting;
        return {
          validator: "pdfjs-sandbox-v1",
          verdict: "valid",
        };
      }),
    });
    const first = new TestResponse();
    const overloaded = new TestResponse();
    const firstRequest = handler.handle(
      request(["%PDF"], {
        "content-type": "application/pdf",
      }),
      first.asServerResponse(),
    );

    await Promise.resolve();
    await handler.handle(
      request(["%PDF"], {
        "content-type": "application/pdf",
      }),
      overloaded.asServerResponse(),
    );
    release?.();
    await firstRequest;

    expect(first.statusCode).toBe(200);
    expect(overloaded.statusCode).toBe(503);
    expect(overloaded.headers.get("retry-after")).toBe("1");
  });

  it("exposes health without authentication and hides parser failures", async () => {
    const onError = vi.fn();
    const handler = new PdfSandboxRequestHandler({
      authToken: "sandbox-secret",
      maxConcurrency: 2,
      onError,
      validator: validator(async () => {
        throw new Error("parser internals");
      }),
    });
    const health = new TestResponse();
    const failed = new TestResponse();

    await handler.handle(
      request([], {}, "GET", "/health"),
      health.asServerResponse(),
    );
    await handler.handle(
      request(["%PDF"], {
        authorization: "Bearer sandbox-secret",
        "content-type": "application/pdf",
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
      error: "validation_failed",
    });
    expect(onError).toHaveBeenCalledOnce();
  });
});

function validator(
  validate: (
    source: AsyncIterable<Uint8Array>,
  ) => Promise<VaultFormatValidationResult>,
): VaultFormatValidator {
  return {
    contentType: "application/pdf",
    validate,
  };
}

function request(
  chunks: string[],
  headers: IncomingHttpHeaders,
  method = "POST",
  url = "/v1/validate",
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
  private body = "";
  destroyed = false;
  writableEnded = false;

  asServerResponse(): ServerResponse {
    return this as unknown as ServerResponse;
  }

  end(payload?: string): this {
    if (payload) {
      this.body += payload;
    }

    this.writableEnded = true;
    return this;
  }

  json(): unknown {
    return JSON.parse(this.body);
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
