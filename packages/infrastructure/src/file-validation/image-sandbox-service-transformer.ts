import { Readable } from "node:stream";

import type {
  VaultDerivativeTransformer,
  VaultDerivativeTransformResult,
} from "@artist-guild/domain";

export interface ImageSandboxServiceTransformerOptions {
  authToken?: string;
  maxResponseBytes?: number;
  timeoutMs?: number;
}

const SUPPORTED_CONTENT_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/tiff",
  "image/vnd.adobe.photoshop",
  "image/webp",
]);

export class ImageSandboxServiceTransformer
  implements VaultDerivativeTransformer
{
  private readonly authToken: string | undefined;
  private readonly endpoint: URL;
  private readonly maxResponseBytes: number;
  private readonly timeoutMs: number;

  constructor(
    endpoint: string,
    options: ImageSandboxServiceTransformerOptions = {},
  ) {
    this.endpoint = validateEndpoint(endpoint);
    this.authToken = optionalToken(options.authToken);
    this.maxResponseBytes = positiveInteger(
      options.maxResponseBytes,
      16 * 1024 * 1024,
      "Image sandbox 응답 크기",
    );
    this.timeoutMs = positiveInteger(
      options.timeoutMs,
      60_000,
      "Image sandbox 서비스 timeout",
    );
  }

  supports(contentType: string): boolean {
    return SUPPORTED_CONTENT_TYPES.has(normalizeContentType(contentType));
  }

  async transform(
    contentType: string,
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultDerivativeTransformResult | null> {
    const normalizedContentType = normalizeContentType(contentType);

    if (!this.supports(normalizedContentType)) {
      throw new Error(
        "Image sandbox가 지원하지 않는 Content-Type입니다.",
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.timeoutMs,
    );
    timeout.unref();
    let response: Response;

    try {
      const headers = new Headers({
        accept: "image/webp",
        "content-type": normalizedContentType,
      });

      if (this.authToken) {
        headers.set(
          "authorization",
          `Bearer ${this.authToken}`,
        );
      }

      const request: RequestInit & { duplex: "half" } = {
        body: Readable.toWeb(
          Readable.from(source),
        ) as unknown as NonNullable<RequestInit["body"]>,
        duplex: "half",
        headers,
        method: "POST",
        signal: controller.signal,
      };
      response = await fetch(this.endpoint, request);
    } catch (error) {
      clearTimeout(timeout);

      if (controller.signal.aborted) {
        throw new Error(
          "Image sandbox 서비스 요청 시간이 초과했습니다.",
          { cause: error },
        );
      }

      throw new Error(
        "Image sandbox 서비스 요청에 실패했습니다.",
        { cause: error },
      );
    }

    try {
      if (response.status === 204) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(
          `Image sandbox 서비스가 요청을 거부했습니다: ${response.status}`,
        );
      }

      if (
        normalizeContentType(
          response.headers.get("content-type") ?? "",
        ) !== "image/webp"
      ) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(
          "Image sandbox 응답 Content-Type이 올바르지 않습니다.",
        );
      }

      const body = await readBoundedResponse(
        response,
        this.maxResponseBytes,
      );
      const height = responseInteger(
        response.headers,
        "x-derivative-height",
      );
      const width = responseInteger(
        response.headers,
        "x-derivative-width",
      );
      const processor = response.headers.get(
        "x-derivative-processor",
      );

      if (
        processor !== expectedProcessor(normalizedContentType)
      ) {
        throw new Error(
          "Image sandbox 응답 processor가 올바르지 않습니다.",
        );
      }

      return {
        body,
        contentType: "image/webp",
        height,
        processor,
        width,
      };
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(
          "Image sandbox 서비스 요청 시간이 초과했습니다.",
          { cause: error },
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function expectedProcessor(contentType: string): string {
  if (contentType === "application/pdf") {
    return "pdfjs-container-v1";
  }

  return contentType === "image/vnd.adobe.photoshop"
    ? "psd-container-v1"
    : "sharp-container-v1";
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!response.body) {
    throw new Error("Image sandbox 서비스 응답 본문이 없습니다.");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(
          "Image sandbox 서비스 응답 크기가 비정상입니다.",
        );
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    throw new Error("Image sandbox 서비스 응답이 비어 있습니다.");
  }

  return Uint8Array.from(
    Buffer.concat(
      chunks.map((chunk) =>
        Buffer.from(
          chunk.buffer,
          chunk.byteOffset,
          chunk.byteLength,
        ),
      ),
      totalBytes,
    ),
  );
}

function validateEndpoint(value: string): URL {
  let endpoint: URL;

  try {
    endpoint = new URL(value);
  } catch (error) {
    throw new Error("Image sandbox 서비스 URL이 올바르지 않습니다.", {
      cause: error,
    });
  }

  if (
    (endpoint.protocol !== "http:" &&
      endpoint.protocol !== "https:") ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    endpoint.search
  ) {
    throw new Error("Image sandbox 서비스 URL이 올바르지 않습니다.");
  }

  if (endpoint.pathname === "/") {
    endpoint.pathname = "/v1/derive";
  }

  return endpoint;
}

function optionalToken(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const token = value.trim();

  if (token.length === 0 || token.length > 4_096) {
    throw new Error("Image sandbox 인증 토큰이 올바르지 않습니다.");
  }

  return token;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  const resolved = value ?? fallback;

  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    throw new Error(`${name}는 1 이상의 정수여야 합니다.`);
  }

  return resolved;
}

function responseInteger(headers: Headers, name: string): number {
  const value = headers.get(name);
  const parsed = value ? Number(value) : Number.NaN;

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Image sandbox 응답 ${name} 값이 올바르지 않습니다.`);
  }

  return parsed;
}

function normalizeContentType(value: string): string {
  return value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}
