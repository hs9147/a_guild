import { Readable } from "node:stream";

import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

export interface PdfSandboxServiceValidatorOptions {
  authToken?: string;
  maxResponseBytes?: number;
  timeoutMs?: number;
}

const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024;

export class PdfSandboxServiceValidator
  implements VaultFormatValidator
{
  readonly contentType = "application/pdf";
  private readonly authToken: string | undefined;
  private readonly endpoint: URL;
  private readonly maxResponseBytes: number;
  private readonly timeoutMs: number;

  constructor(
    endpoint: string,
    options: PdfSandboxServiceValidatorOptions = {},
  ) {
    this.endpoint = validateEndpoint(endpoint);
    this.authToken = optionalToken(options.authToken);
    this.maxResponseBytes = positiveInteger(
      options.maxResponseBytes,
      DEFAULT_MAX_RESPONSE_BYTES,
      "PDF sandbox 응답 크기",
    );
    this.timeoutMs = positiveInteger(
      options.timeoutMs,
      60_000,
      "PDF sandbox 서비스 timeout",
    );
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.timeoutMs,
    );
    timeout.unref();
    let response: Response;

    try {
      const headers = new Headers({
        accept: "application/json",
        "content-type": "application/pdf",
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
        throw new Error("PDF sandbox 서비스 요청 시간이 초과했습니다.", {
          cause: error,
        });
      }

      throw new Error("PDF sandbox 서비스 요청에 실패했습니다.", {
        cause: error,
      });
    }

    try {
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(
          `PDF sandbox 서비스가 요청을 거부했습니다: ${response.status}`,
        );
      }

      const body = await readBoundedResponse(
        response,
        this.maxResponseBytes,
      );
      let result: unknown;

      try {
        result = JSON.parse(body);
      } catch (error) {
        throw new Error(
          "PDF sandbox 서비스 응답이 올바르지 않습니다.",
          {
            cause: error,
          },
        );
      }

      if (!isRecord(result)) {
        throw new Error(
          "PDF sandbox 서비스 응답 계약이 올바르지 않습니다.",
        );
      }

      if (result.verdict === "valid") {
        return {
          validator: "pdfjs-container-v1",
          verdict: "valid",
        };
      }

      if (
        result.verdict === "invalid" &&
        (result.failureCode === "file_structure_invalid" ||
          result.failureCode === "polyglot_suspected")
      ) {
        return {
          failureCode: result.failureCode,
          validator: "pdfjs-container-v1",
          verdict: "invalid",
        };
      }

      throw new Error(
        "PDF sandbox 서비스 응답 계약이 올바르지 않습니다.",
      );
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error("PDF sandbox 서비스 요청 시간이 초과했습니다.", {
          cause: error,
        });
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!response.body) {
    throw new Error("PDF sandbox 서비스 응답 본문이 없습니다.");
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
          "PDF sandbox 서비스 응답 크기가 비정상입니다.",
        );
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(
    chunks.map((chunk) =>
      Buffer.from(
        chunk.buffer,
        chunk.byteOffset,
        chunk.byteLength,
      ),
    ),
  ).toString("utf8");
}

function validateEndpoint(value: string): URL {
  let endpoint: URL;

  try {
    endpoint = new URL(value);
  } catch (error) {
    throw new Error("PDF sandbox 서비스 URL이 올바르지 않습니다.", {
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
    throw new Error("PDF sandbox 서비스 URL이 올바르지 않습니다.");
  }

  if (endpoint.pathname === "/") {
    endpoint.pathname = "/v1/validate";
  }

  return endpoint;
}

function optionalToken(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const token = value.trim();

  if (token.length === 0 || token.length > 4_096) {
    throw new Error("PDF sandbox 인증 토큰이 올바르지 않습니다.");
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}
