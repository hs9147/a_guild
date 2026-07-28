import { afterEach, describe, expect, it, vi } from "vitest";

import { PdfSandboxServiceValidator } from "../src/index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PdfSandboxServiceValidator", () => {
  it("streams PDF bytes with authentication and maps a valid result", async () => {
    let received = Buffer.alloc(0);
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, request?: RequestInit) => {
        expect(new Headers(request?.headers).get("authorization")).toBe(
        "Bearer sandbox-secret",
        );
        expect(
          (request as RequestInit & { duplex?: string }).duplex,
        ).toBe("half");
        received = await readRequestBody(request);

        return jsonResponse({
          validator: "pdfjs-sandbox-v1",
          verdict: "valid",
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const validator = new PdfSandboxServiceValidator("http://pdf-sandbox", {
      authToken: "sandbox-secret",
    });

    await expect(
      validator.validate(
        fragmented(new TextEncoder().encode("%PDF-test"), 2),
      ),
    ).resolves.toEqual({
      validator: "pdfjs-container-v1",
      verdict: "valid",
    });
    expect(received.toString("utf8")).toBe("%PDF-test");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("preserves deterministic rejection codes from the service", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
        failureCode: "polyglot_suspected",
        validator: "pdfjs-sandbox-v1",
        verdict: "invalid",
        }),
      ),
    );

    await expect(
      new PdfSandboxServiceValidator("http://pdf-sandbox").validate(
        fragmented(new Uint8Array([1, 2, 3]), 1),
      ),
    ).resolves.toEqual({
      failureCode: "polyglot_suspected",
      validator: "pdfjs-container-v1",
      verdict: "invalid",
    });
  });

  it("treats service errors, oversized responses and timeouts as retryable failures", async () => {
    const source = [new Uint8Array([1])];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );

    await expect(
      new PdfSandboxServiceValidator("http://pdf-sandbox").validate(
        source,
      ),
    ).rejects.toThrow("503");

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("x".repeat(128), {
            headers: { "content-type": "application/json" },
            status: 200,
          }),
      ),
    );
    await expect(
      new PdfSandboxServiceValidator("http://pdf-sandbox", {
        maxResponseBytes: 64,
      }).validate(source),
    ).rejects.toThrow("응답 크기");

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
      new PdfSandboxServiceValidator("http://pdf-sandbox", {
        timeoutMs: 10,
      }).validate(source),
    ).rejects.toThrow("시간이 초과");
  });

  it("rejects unsafe service URLs and invalid options", () => {
    expect(
      () =>
        new PdfSandboxServiceValidator(
          "http://user:password@example.com/v1/validate",
        ),
    ).toThrow("URL");
    expect(
      () =>
        new PdfSandboxServiceValidator(
          "file:///tmp/pdf-sandbox.sock",
        ),
    ).toThrow("URL");
    expect(
      () =>
        new PdfSandboxServiceValidator("http://localhost", {
          timeoutMs: 0,
        }),
    ).toThrow("timeout");
  });
});

function jsonResponse(
  body: Record<string, unknown>,
): Response {
  return Response.json(body, {
    headers: {
      "cache-control": "no-store",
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
