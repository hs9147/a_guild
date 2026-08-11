import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GoogleCloudVisionWebProvider,
  type GoogleAccessTokenProvider,
} from "../src/index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GoogleCloudVisionWebProvider", () => {
  it("sends only WebP bytes and normalizes web detection matches", async () => {
    const fetchMock = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        expect(String(input)).toBe(
          "http://127.0.0.1:9999/v1/images:annotate",
        );
        const headers = new Headers(init?.headers);

        expect(headers.get("authorization")).toBe(
          "Bearer access-token",
        );
        expect(headers.get("x-goog-user-project")).toBe(
          "quota-project",
        );
        expect(headers.get("x-goog-request-reason")).toBe(
          "artist-guild monitoring call call-42",
        );
        const request = JSON.parse(String(init?.body));

        expect(request).toEqual({
          requests: [
            {
              features: [
                {
                  maxResults: 25,
                  type: "WEB_DETECTION",
                },
              ],
              image: {
                content: Buffer.from("public-webp").toString(
                  "base64",
                ),
              },
            },
          ],
        });
        expect(JSON.stringify(request)).not.toContain("workspace");
        expect(JSON.stringify(request)).not.toContain("source/");

        return jsonResponse({
          responses: [
            {
              webDetection: {
                fullMatchingImages: [
                  {
                    score: 0.98,
                    url: "https://cdn.example/full.webp",
                  },
                ],
                pagesWithMatchingImages: [
                  {
                    fullMatchingImages: [
                      {
                        score: 0.97,
                        url: "https://cdn.example/page.webp",
                      },
                    ],
                    partialMatchingImages: [
                      {
                        score: 0.4,
                        url: "https://cdn.example/crop.webp",
                      },
                    ],
                    url:
                      "https://example.com/art?utm_source=google",
                  },
                  {
                    url: "ftp://invalid.example/image",
                  },
                ],
                partialMatchingImages: [
                  {
                    score: 0.2,
                    url: "https://cdn.example/full.webp",
                  },
                ],
                visuallySimilarImages: [
                  {
                    score: 0.75,
                    url: "https://similar.example/image.webp",
                  },
                ],
              },
            },
          ],
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GoogleCloudVisionWebProvider({
      accessTokenProvider: tokenProvider("access-token"),
      endpoint: "http://127.0.0.1:9999/v1/images:annotate",
      maxResults: 25,
      quotaProject: "quota-project",
    });

    expect(
      provider.supports({
        contentType: "image/webp",
        sizeBytes: 11,
      }),
    ).toBe(true);
    const result = await provider.search(
      {
        body: fragmented(Buffer.from("public-webp"), 2),
        contentType: "image/webp",
      },
      {
        requestCorrelationId: "call-42",
        workId: "work-1",
        workspaceId: "workspace-1",
      },
    );

    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({
      imageUrl: "https://cdn.example/page.webp",
      matchType: "exact",
      providerScore: 0.97,
      sourceUrl: "https://example.com/art",
    });
    expect(result[1]).toMatchObject({
      matchType: "exact",
      sourceUrl: "https://cdn.example/full.webp",
    });
    expect(result[2]).toMatchObject({
      matchType: "similar",
      sourceUrl: "https://similar.example/image.webp",
    });
    expect(result.every((match) =>
      /^[0-9a-f]{64}$/u.test(match.providerResultId ?? ""),
    )).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("accepts an empty Web Detection result", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          responses: [{ webDetection: {} }],
        }),
      ),
    );
    const provider = new GoogleCloudVisionWebProvider({
      accessTokenProvider: tokenProvider("access-token"),
      endpoint: "http://localhost:9999/v1/images:annotate",
    });

    await expect(
      provider.search({
        body: singleChunk(Buffer.from("webp")),
        contentType: "image/webp",
      }),
    ).resolves.toEqual([]);
  });

  it("rejects source formats and inputs outside the derivative boundary", async () => {
    const getAccessToken = vi.fn(async () => "access-token");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GoogleCloudVisionWebProvider({
      accessTokenProvider: { getAccessToken },
      endpoint: "http://localhost:9999/v1/images:annotate",
      maxInputBytes: 4,
    });

    await expect(
      provider.search({
        body: singleChunk(Buffer.from("source")),
        contentType: "image/png",
      }),
    ).rejects.toThrow("공개 WebP");
    await expect(
      provider.search({
        body: singleChunk(Buffer.from("large")),
        contentType: "image/webp",
      }),
    ).rejects.toThrow("입력 파생본 크기");
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects provider failures and malformed response contracts", async () => {
    const provider = new GoogleCloudVisionWebProvider({
      accessTokenProvider: tokenProvider("access-token"),
      endpoint: "http://localhost:9999/v1/images:annotate",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 429 })),
    );
    await expect(search(provider)).rejects.toThrow("429");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          responses: [
            {
              error: {
                message: "quota exhausted",
              },
            },
          ],
        }),
      ),
    );
    await expect(search(provider)).rejects.toThrow(
      "quota exhausted",
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("not-json", {
          headers: {
            "content-type": "text/plain",
          },
          status: 200,
        }),
      ),
    );
    await expect(search(provider)).rejects.toThrow("Content-Type");
  });

  it("bounds authentication time, response bytes, and configuration", async () => {
    const never = new Promise<string>(() => undefined);
    const timedOut = new GoogleCloudVisionWebProvider({
      accessTokenProvider: {
        getAccessToken: async () => never,
      },
      endpoint: "http://localhost:9999/v1/images:annotate",
      timeoutMs: 10,
    });

    await expect(search(timedOut)).rejects.toThrow("인증 시간");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          responses: [
            {
              webDetection: {
                visuallySimilarImages: [
                  {
                    url: `https://example.com/${"x".repeat(128)}`,
                  },
                ],
              },
            },
          ],
        }),
      ),
    );
    const bounded = new GoogleCloudVisionWebProvider({
      accessTokenProvider: tokenProvider("access-token"),
      endpoint: "http://localhost:9999/v1/images:annotate",
      maxResponseBytes: 64,
    });

    await expect(search(bounded)).rejects.toThrow("응답 크기");
    expect(
      () =>
        new GoogleCloudVisionWebProvider({
          endpoint: "http://vision.googleapis.com/v1/images:annotate",
        }),
    ).toThrow("안전하지");
    expect(
      () =>
        new GoogleCloudVisionWebProvider({
          endpoint:
            "https://vision.googleapis.com/v1/images:annotate?key=secret",
        }),
    ).toThrow("안전하지");
    expect(
      () =>
        new GoogleCloudVisionWebProvider({
          maxResults: 51,
        }),
    ).toThrow("50 이하");
    expect(
      () =>
        new GoogleCloudVisionWebProvider({
          maxInputBytes: 7 * 1024 * 1024 + 1,
        }),
    ).toThrow("7340032 이하");
  });
});

function tokenProvider(token: string): GoogleAccessTokenProvider {
  return {
    getAccessToken: async () => token,
  };
}

function search(
  provider: GoogleCloudVisionWebProvider,
): Promise<readonly unknown[]> {
  return provider.search({
    body: singleChunk(Buffer.from("webp")),
    contentType: "image/webp",
  });
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: {
      "content-type": "application/json; charset=utf-8",
    },
    status: 200,
  });
}

async function* singleChunk(
  bytes: Uint8Array,
): AsyncIterable<Uint8Array> {
  yield bytes;
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
