import { Readable } from "node:stream";

import type {
  BrowserScreenshotRenderer,
  BrowserScreenshotRenderResult,
} from "@artist-guild/domain";
import { BrowserScreenshotRenderFailure } from "@artist-guild/domain";

export interface BrowserSandboxScreenshotRendererOptions {
  authToken?: string;
  maxResponseBytes?: number;
  timeoutMs?: number;
}

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export class BrowserSandboxScreenshotRenderer
  implements BrowserScreenshotRenderer
{
  private readonly authToken: string | undefined;
  private readonly endpoint: URL;
  private readonly maxResponseBytes: number;
  private readonly timeoutMs: number;

  constructor(
    endpoint: string,
    options: BrowserSandboxScreenshotRendererOptions = {},
  ) {
    this.endpoint = validateEndpoint(endpoint);
    this.authToken = optionalToken(options.authToken);
    this.maxResponseBytes = positiveInteger(
      options.maxResponseBytes,
      16 * 1024 * 1024,
      "Browser sandbox 응답 크기",
    );
    this.timeoutMs = positiveInteger(
      options.timeoutMs,
      45_000,
      "Browser sandbox timeout",
    );
  }

  async render(
    contentType: "application/xhtml+xml" | "text/html",
    source: Uint8Array,
  ): Promise<BrowserScreenshotRenderResult> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.timeoutMs,
    );
    timeout.unref();
    let response: Response;

    try {
      const headers = new Headers({
        accept: "image/png",
        "content-type": `${contentType}; charset=utf-8`,
      });
      if (this.authToken) {
        headers.set("authorization", `Bearer ${this.authToken}`);
      }
      const request: RequestInit & { duplex: "half" } = {
        body: Readable.toWeb(
          Readable.from([source]),
        ) as unknown as NonNullable<RequestInit["body"]>,
        duplex: "half",
        headers,
        method: "POST",
        signal: controller.signal,
      };
      response = await fetch(this.endpoint, request);
    } catch (error) {
      clearTimeout(timeout);
      throw new Error(
        controller.signal.aborted
          ? "Browser sandbox 요청 시간이 초과했습니다."
          : "Browser sandbox 요청에 실패했습니다.",
        { cause: error },
      );
    }

    try {
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status === 413 || response.status === 422) {
          throw new BrowserScreenshotRenderFailure(
            response.status === 413
              ? "browser_input_too_large"
              : "browser_render_rejected",
            response.status === 413
              ? "브라우저 렌더링 입력이 허용 크기를 초과했습니다."
              : "격리 브라우저가 HTML 렌더링을 거부했습니다.",
          );
        }
        throw new Error(
          `Browser sandbox가 요청을 거부했습니다: ${response.status}`,
        );
      }
      if (
        normalizeContentType(
          response.headers.get("content-type") ?? "",
        ) !== "image/png"
      ) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(
          "Browser sandbox 응답 Content-Type이 올바르지 않습니다.",
        );
      }

      const bytes = await readBoundedResponse(
        response,
        this.maxResponseBytes,
      );
      if (
        bytes.byteLength < PNG_SIGNATURE.byteLength ||
        PNG_SIGNATURE.some((value, index) => bytes[index] !== value)
      ) {
        throw new Error(
          "Browser sandbox 응답 PNG signature가 올바르지 않습니다.",
        );
      }
      const browserRenderer = response.headers
        .get("x-browser-renderer")
        ?.trim();
      if (!browserRenderer || browserRenderer.length > 200) {
        throw new Error(
          "Browser sandbox 응답 renderer가 올바르지 않습니다.",
        );
      }

      return {
        browserRenderer,
        bytes,
        height: responseInteger(response.headers, "x-screenshot-height"),
        width: responseInteger(response.headers, "x-screenshot-width"),
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!response.body) {
    throw new Error("Browser sandbox 응답 본문이 없습니다.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new Error("Browser sandbox 응답 크기가 제한을 초과했습니다.");
    }
    chunks.push(value);
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function responseInteger(headers: Headers, name: string): number {
  const value = Number(headers.get(name));
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Browser sandbox 응답 ${name}이 올바르지 않습니다.`);
  }
  return value;
}

function validateEndpoint(value: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(value.trim());
  } catch {
    throw new Error("Browser sandbox URL이 올바르지 않습니다.");
  }
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  ) {
    throw new Error("Browser sandbox URL이 올바르지 않습니다.");
  }
  return endpoint;
}

function optionalToken(value: string | undefined): string | undefined {
  const token = value?.trim();
  if (value !== undefined && (!token || token.length > 4_096)) {
    throw new Error("Browser sandbox 인증 토큰이 올바르지 않습니다.");
  }
  return token;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < 1) {
    throw new Error(`${name}는 1 이상의 정수여야 합니다.`);
  }
  return resolved;
}

function normalizeContentType(value: string): string {
  return value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}
