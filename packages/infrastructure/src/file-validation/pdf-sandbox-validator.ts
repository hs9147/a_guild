import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

import { PDF_SANDBOX_PROGRAM } from "./pdf-sandbox-program.js";

export interface PdfSandboxValidatorOptions {
  maxHeapMb?: number;
  maxImagePixels?: number;
  maxOperators?: number;
  maxPageDimension?: number;
  maxPages?: number;
  maxStreamBytes?: number;
  timeoutMs?: number;
}

interface PdfSandboxLimits {
  maxHeapMb: number;
  maxImagePixels: number;
  maxOperators: number;
  maxPageDimension: number;
  maxPages: number;
  maxStreamBytes: number;
  timeoutMs: number;
}

interface ProcessExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  spawnError?: Error;
}

const require = createRequire(import.meta.url);
const PDF_JS_MODULE_URL = pathToFileURL(
  require.resolve("pdfjs-dist/legacy/build/pdf.mjs"),
).href;
const PROTOCOL_OUTPUT_LIMIT = 64 * 1024;
const TAIL_BYTES = 4 * 1024;

export class PdfSandboxValidator implements VaultFormatValidator {
  readonly contentType = "application/pdf";
  private readonly limits: PdfSandboxLimits;

  constructor(options: PdfSandboxValidatorOptions = {}) {
    this.limits = {
      maxHeapMb: positiveInteger(
        options.maxHeapMb,
        256,
        "PDF sandbox heap MiB",
      ),
      maxImagePixels: positiveInteger(
        options.maxImagePixels,
        100_000_000,
        "PDF image 최대 픽셀 수",
      ),
      maxOperators: positiveInteger(
        options.maxOperators,
        1_000_000,
        "PDF operator 최대 수",
      ),
      maxPageDimension: positiveInteger(
        options.maxPageDimension,
        20_000,
        "PDF page 최대 길이",
      ),
      maxPages: positiveInteger(
        options.maxPages,
        500,
        "PDF 최대 page 수",
      ),
      maxStreamBytes: positiveInteger(
        options.maxStreamBytes,
        100 * 1024 * 1024,
        "PDF 최대 스트림 크기",
      ),
      timeoutMs: positiveInteger(
        options.timeoutMs,
        30_000,
        "PDF sandbox timeout",
      ),
    };
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    const sandbox = this.spawnSandbox();
    const processExit = waitForExit(sandbox);
    const output = collectProtocolOutput(sandbox);
    const envelope = new PdfEnvelopeTracker();
    let sourceError: unknown;

    const trackedSource = (async function* (
      limits: PdfSandboxLimits,
    ): AsyncIterable<Uint8Array> {
      try {
        for await (const chunk of source) {
          envelope.add(chunk);

          if (envelope.totalBytes > limits.maxStreamBytes) {
            throw new PdfInputLimitError();
          }

          yield chunk;
        }
      } catch (error) {
        if (!(error instanceof PdfInputLimitError)) {
          sourceError = error;
        }

        throw error;
      }
    })(this.limits);

    try {
      await pipeline(Readable.from(trackedSource), sandbox.stdin);
    } catch (error) {
      sandbox.kill("SIGKILL");
      const exit = await processExit;

      if (sourceError !== undefined) {
        throw sourceError;
      }

      if (error instanceof PdfInputLimitError || exit.signal) {
        return invalid("file_structure_invalid");
      }

      if (exit.spawnError) {
        throw new Error(
          "PDF 격리 프로세스를 시작하지 못했습니다.",
          { cause: exit.spawnError },
        );
      }

      throw new Error("PDF 격리 프로세스 입력 전송에 실패했습니다.", {
        cause: error,
      });
    }

    const envelopeFailure = envelope.failureCode();

    if (envelopeFailure) {
      sandbox.kill("SIGKILL");
      await processExit;
      return invalid(envelopeFailure);
    }

    const exit = await waitWithTimeout(
      sandbox,
      processExit,
      this.limits.timeoutMs,
    );

    if (exit === "timeout" || exit.signal) {
      return invalid("file_structure_invalid");
    }

    if (exit.spawnError) {
      throw new Error("PDF 격리 프로세스를 시작하지 못했습니다.", {
        cause: exit.spawnError,
      });
    }

    if (exit.code !== 0) {
      throw new Error(
        `PDF 격리 프로세스가 비정상 종료했습니다: ${exit.code}`,
      );
    }

    const protocol = await output;

    if (protocol === "overflow") {
      throw new Error("PDF 격리 프로세스 응답 크기가 비정상입니다.");
    }

    let result: unknown;

    try {
      result = JSON.parse(protocol);
    } catch (error) {
      throw new Error("PDF 격리 프로세스 응답이 올바르지 않습니다.", {
        cause: error,
      });
    }

    if (
      !result ||
      typeof result !== "object" ||
      !("verdict" in result) ||
      (result.verdict !== "valid" &&
        result.verdict !== "invalid")
    ) {
      throw new Error("PDF 격리 프로세스 응답 계약이 올바르지 않습니다.");
    }

    return result.verdict === "valid"
      ? {
          validator: "pdfjs-sandbox-v1",
          verdict: "valid",
        }
      : invalid("file_structure_invalid");
  }

  private spawnSandbox(): ChildProcessWithoutNullStreams {
    const sandbox = spawn(
      process.execPath,
      [
        `--max-old-space-size=${this.limits.maxHeapMb}`,
        "--input-type=module",
        "--eval",
        PDF_SANDBOX_PROGRAM,
        PDF_JS_MODULE_URL,
        JSON.stringify({
          maxImagePixels: this.limits.maxImagePixels,
          maxInputBytes: this.limits.maxStreamBytes,
          maxOperators: this.limits.maxOperators,
          maxPageDimension: this.limits.maxPageDimension,
          maxPages: this.limits.maxPages,
        }),
      ],
      {
        cwd: tmpdir(),
        env: {
          LANG: "C",
          NODE_ENV: "production",
        },
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    sandbox.stderr.resume();
    return sandbox;
  }
}

class PdfEnvelopeTracker {
  private readonly header = new Uint8Array(16);
  private headerBytes = 0;
  private readonly tail = new RollingByteWindow(TAIL_BYTES);
  totalBytes = 0;

  add(bytes: Uint8Array): void {
    this.totalBytes += bytes.byteLength;

    if (this.headerBytes < this.header.byteLength) {
      const length = Math.min(
        bytes.byteLength,
        this.header.byteLength - this.headerBytes,
      );
      this.header.set(bytes.subarray(0, length), this.headerBytes);
      this.headerBytes += length;
    }

    this.tail.add(bytes);
  }

  failureCode():
    | "file_structure_invalid"
    | "polyglot_suspected"
    | null {
    const header = ascii(
      this.header.subarray(0, this.headerBytes),
    );

    if (
      !/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/.test(header)
    ) {
      return "file_structure_invalid";
    }

    const tail = ascii(this.tail.bytes());
    const eofIndex = tail.lastIndexOf("%%EOF");

    if (eofIndex < 0) {
      return "file_structure_invalid";
    }

    const suffix = tail.slice(eofIndex + 5);

    if (!/^[\x00\x09\x0a\x0c\x0d\x20]*$/.test(suffix)) {
      return "polyglot_suspected";
    }

    const beforeEof = tail.slice(0, eofIndex);
    const startXref =
      /startxref[\x00\x09\x0a\x0c\x0d\x20]+([0-9]+)[\x00\x09\x0a\x0c\x0d\x20]*$/.exec(
        beforeEof,
      );
    const offset = startXref ? Number(startXref[1]) : NaN;

    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset >= this.totalBytes
    ) {
      return "file_structure_invalid";
    }

    return null;
  }
}

class RollingByteWindow {
  private readonly buffer: Uint8Array;
  private length = 0;
  private writeOffset = 0;

  constructor(private readonly capacity: number) {
    this.buffer = new Uint8Array(capacity);
  }

  add(bytes: Uint8Array): void {
    if (bytes.byteLength >= this.capacity) {
      this.buffer.set(
        bytes.subarray(bytes.byteLength - this.capacity),
      );
      this.length = this.capacity;
      this.writeOffset = 0;
      return;
    }

    const firstLength = Math.min(
      bytes.byteLength,
      this.capacity - this.writeOffset,
    );
    this.buffer.set(bytes.subarray(0, firstLength), this.writeOffset);

    if (firstLength < bytes.byteLength) {
      this.buffer.set(bytes.subarray(firstLength), 0);
    }

    this.writeOffset =
      (this.writeOffset + bytes.byteLength) % this.capacity;
    this.length = Math.min(
      this.capacity,
      this.length + bytes.byteLength,
    );
  }

  bytes(): Uint8Array {
    if (this.length < this.capacity) {
      return this.buffer.slice(0, this.length);
    }

    const result = new Uint8Array(this.capacity);
    const first = this.buffer.subarray(this.writeOffset);
    result.set(first);
    result.set(
      this.buffer.subarray(0, this.writeOffset),
      first.byteLength,
    );
    return result;
  }
}

class PdfInputLimitError extends Error {}

function waitForExit(
  sandbox: ChildProcessWithoutNullStreams,
): Promise<ProcessExit> {
  return new Promise((resolve) => {
    let settled = false;

    sandbox.once("error", (error) => {
      if (!settled) {
        settled = true;
        resolve({
          code: null,
          signal: null,
          spawnError: error,
        });
      }
    });
    sandbox.once("close", (code, signal) => {
      if (!settled) {
        settled = true;
        resolve({ code, signal });
      }
    });
  });
}

function collectProtocolOutput(
  sandbox: ChildProcessWithoutNullStreams,
): Promise<"overflow" | string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let overflow = false;

    sandbox.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.byteLength;

      if (bytes > PROTOCOL_OUTPUT_LIMIT) {
        overflow = true;
        sandbox.kill("SIGKILL");
        return;
      }

      chunks.push(chunk);
    });
    sandbox.stdout.once("end", () => {
      resolve(
        overflow
          ? "overflow"
          : Buffer.concat(chunks).toString("utf8"),
      );
    });
  });
}

async function waitWithTimeout(
  sandbox: ChildProcessWithoutNullStreams,
  processExit: Promise<ProcessExit>,
  timeoutMs: number,
): Promise<ProcessExit | "timeout"> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
    timer.unref();
  });
  const result = await Promise.race([processExit, timeout]);

  if (timer) {
    clearTimeout(timer);
  }

  if (result === "timeout") {
    sandbox.kill("SIGKILL");
    await processExit;
  }

  return result;
}

function invalid(
  failureCode:
    | "file_structure_invalid"
    | "polyglot_suspected",
): VaultFormatValidationResult {
  return {
    failureCode,
    validator: "pdfjs-sandbox-v1",
    verdict: "invalid",
  };
}

function ascii(bytes: Uint8Array): string {
  return Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).toString("latin1");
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
