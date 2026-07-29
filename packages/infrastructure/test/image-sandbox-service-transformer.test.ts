import { afterEach, describe, expect, it, vi } from "vitest";

import { ImageSandboxServiceTransformer } from "../src/index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ImageSandboxServiceTransformer", () => {
  it("streams source bytes and validates the WebP response contract", async () => {
    let received = Buffer.alloc(0);
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, request?: RequestInit) => {
        const headers = new Headers(request?.headers);

        expect(headers.get("authorization")).toBe(
          "Bearer sandbox-secret",
        );
        expect(headers.get("content-type")).toBe("image/png");
        expect(
          (request as RequestInit & { duplex?: string }).duplex,
        ).toBe("half");
        received = await readRequestBody(request);

        return derivativeResponse(Buffer.from("webp-output"), {
          height: 600,
          width: 800,
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const transformer = new ImageSandboxServiceTransformer(
      "http://image-sandbox",
      { authToken: "sandbox-secret" },
    );

    await expect(
      transformer.transform(
        "image/png",
        fragmented(Buffer.from("png-source"), 2),
      ),
    ).resolves.toEqual({
      body: Uint8Array.from(Buffer.from("webp-output")),
      contentType: "image/webp",
      height: 600,
      processor: "sharp-container-v1",
      width: 800,
    });
    expect(received.toString("utf8")).toBe("png-source");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("supports configured raster, PDF, and PSD input types", () => {
    const transformer = new ImageSandboxServiceTransformer(
      "http://image-sandbox",
    );

    expect(transformer.supports("image/jpeg")).toBe(true);
    expect(transformer.supports("image/png")).toBe(true);
    expect(transformer.supports("image/tiff")).toBe(true);
    expect(transformer.supports("image/webp")).toBe(true);
    expect(transformer.supports("application/pdf")).toBe(true);
    expect(
      transformer.supports("image/vnd.adobe.photoshop"),
    ).toBe(true);
  });

  it("accepts the PDF renderer response identity", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        derivativeResponse(
          Buffer.from("pdf-webp-output"),
          {
            height: 400,
            width: 300,
          },
          "pdfjs-container-v1",
        ),
      ),
    );
    const transformer = new ImageSandboxServiceTransformer(
      "http://image-sandbox",
    );

    await expect(
      transformer.transform("application/pdf", [
        new TextEncoder().encode("%PDF-source"),
      ]),
    ).resolves.toMatchObject({
      contentType: "image/webp",
      height: 400,
      processor: "pdfjs-container-v1",
      width: 300,
    });
  });

  it("accepts the PSD renderer identity and a declined composite", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        derivativeResponse(
          Buffer.from("psd-webp-output"),
          {
            height: 512,
            width: 768,
          },
          "psd-container-v1",
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const transformer = new ImageSandboxServiceTransformer(
      "http://image-sandbox",
    );

    await expect(
      transformer.transform(
        "image/vnd.adobe.photoshop",
        fragmented(Buffer.from("psd-source"), 2),
      ),
    ).resolves.toMatchObject({
      contentType: "image/webp",
      height: 512,
      processor: "psd-container-v1",
      width: 768,
    });
    await expect(
      transformer.transform(
        "image/vnd.adobe.photoshop",
        fragmented(Buffer.from("unsupported-psd"), 2),
      ),
    ).resolves.toBeNull();
  });

  it("rejects service failures and malformed response contracts", async () => {
    const transformer = new ImageSandboxServiceTransformer(
      "http://image-sandbox",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );

    await expect(
      transformer.transform("image/png", [new Uint8Array([1])]),
    ).rejects.toThrow("503");

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("not-webp", {
            headers: {
              "content-type": "text/plain",
              "x-derivative-height": "10",
              "x-derivative-processor": "sharp-container-v1",
              "x-derivative-width": "10",
            },
            status: 200,
          }),
      ),
    );
    await expect(
      transformer.transform("image/png", [new Uint8Array([1])]),
    ).rejects.toThrow("Content-Type");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        derivativeResponse(Buffer.from("x".repeat(128)), {
          height: 10,
          width: 10,
        }),
      ),
    );
    await expect(
      new ImageSandboxServiceTransformer("http://image-sandbox", {
        maxResponseBytes: 64,
      }).transform("image/png", [new Uint8Array([1])]),
    ).rejects.toThrow("응답 크기");
  });

  it("treats timeout as retryable and rejects unsafe configuration", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (
          _input: string | URL | Request,
          request?: RequestInit,
        ) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = request?.signal;

            if (!signal) {
              reject(new Error("AbortSignal이 없습니다."));
              return;
            }

            const rejectAbort = () =>
              reject(signal.reason ?? new Error("aborted"));

            if (signal.aborted) {
              rejectAbort();
              return;
            }

            signal.addEventListener("abort", rejectAbort, {
              once: true,
            });
          }),
      ),
    );

    await expect(
      new ImageSandboxServiceTransformer("http://image-sandbox", {
        timeoutMs: 10,
      }).transform("image/png", [new Uint8Array([1])]),
    ).rejects.toThrow("시간이 초과");
    expect(
      () =>
        new ImageSandboxServiceTransformer(
          "http://user:password@example.com/v1/derive",
        ),
    ).toThrow("URL");
    expect(
      () =>
        new ImageSandboxServiceTransformer(
          "file:///tmp/image-sandbox.sock",
        ),
    ).toThrow("URL");
  });
});

function derivativeResponse(
  body: Buffer,
  dimensions: { height: number; width: number },
  processor = "sharp-container-v1",
): Response {
  return new Response(body, {
    headers: {
      "cache-control": "no-store",
      "content-type": "image/webp",
      "x-derivative-height": String(dimensions.height),
      "x-derivative-processor": processor,
      "x-derivative-width": String(dimensions.width),
    },
    status: 200,
  });
}

async function readRequestBody(
  request: RequestInit | undefined,
): Promise<Buffer> {
  if (!request?.body) {
    throw new Error("테스트 요청 본문이 없습니다.");
  }

  return Buffer.from(
    await new Response(request.body).arrayBuffer(),
  );
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
