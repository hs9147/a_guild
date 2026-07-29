import type {
  VaultDerivativeTransformer,
  VaultDerivativeTransformResult,
} from "@artist-guild/domain";
import sharp from "sharp";

export interface SharpDerivativeTransformerOptions {
  maxDimension?: number;
  maxInputBytes?: number;
  maxInputChannels?: number;
  maxInputPixels?: number;
  maxOutputBytes?: number;
  timeoutMs?: number;
}

const SUPPORTED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/tiff",
  "image/webp",
]);

export class SharpDerivativeTransformer
  implements VaultDerivativeTransformer
{
  private readonly maxDimension: number;
  private readonly maxInputBytes: number;
  private readonly maxInputChannels: number;
  private readonly maxInputPixels: number;
  private readonly maxOutputBytes: number;
  private readonly timeoutSeconds: number;

  constructor(options: SharpDerivativeTransformerOptions = {}) {
    this.maxDimension = positiveInteger(
      options.maxDimension,
      2_048,
      "파생본 최대 길이",
    );
    this.maxInputBytes = positiveInteger(
      options.maxInputBytes,
      100 * 1024 * 1024,
      "파생본 입력 크기",
    );
    this.maxInputChannels = positiveInteger(
      options.maxInputChannels,
      5,
      "파생본 입력 channel 수",
    );
    this.maxInputPixels = positiveInteger(
      options.maxInputPixels,
      100_000_000,
      "파생본 입력 픽셀 수",
    );
    this.maxOutputBytes = positiveInteger(
      options.maxOutputBytes,
      16 * 1024 * 1024,
      "파생본 출력 크기",
    );
    this.timeoutSeconds = Math.max(
      1,
      Math.ceil(
        positiveInteger(
          options.timeoutMs,
          30_000,
          "파생본 처리 timeout",
        ) / 1_000,
      ),
    );
  }

  supports(contentType: string): boolean {
    return SUPPORTED_CONTENT_TYPES.has(
      contentType.trim().toLowerCase(),
    );
  }

  async transform(
    contentType: string,
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultDerivativeTransformResult> {
    if (!this.supports(contentType)) {
      throw new Error(
        "공개 파생본 변환기가 지원하지 않는 Content-Type입니다.",
      );
    }

    const input = await readBounded(source, this.maxInputBytes);
    const metadata = await sharp(input, {
      animated: false,
      failOn: "warning",
      limitInputPixels: this.maxInputPixels,
      pages: 1,
      sequentialRead: true,
    })
      .timeout({ seconds: this.timeoutSeconds })
      .metadata();

    if (
      !metadata.channels ||
      metadata.channels > this.maxInputChannels
    ) {
      throw new Error(
        "공개 파생본 입력 channel 수가 상한을 초과했습니다.",
      );
    }

    const { data, info } = await sharp(input, {
      animated: false,
      autoOrient: true,
      failOn: "warning",
      limitInputPixels: this.maxInputPixels,
      pages: 1,
      sequentialRead: true,
    })
      .resize({
        fit: "inside",
        height: this.maxDimension,
        kernel: "lanczos3",
        width: this.maxDimension,
        withoutEnlargement: true,
      })
      .webp({
        alphaQuality: 90,
        effort: 4,
        quality: 82,
        smartSubsample: true,
      })
      .timeout({ seconds: this.timeoutSeconds })
      .toBuffer({ resolveWithObject: true });

    if (
      data.byteLength === 0 ||
      data.byteLength > this.maxOutputBytes ||
      !info.width ||
      !info.height
    ) {
      throw new Error("공개 파생본 출력 크기가 올바르지 않습니다.");
    }

    return {
      body: data,
      contentType: "image/webp",
      height: info.height,
      processor: "sharp-webp-v1",
      width: info.width,
    };
  }
}

async function readBounded(
  source: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of source) {
    totalBytes += chunk.byteLength;

    if (totalBytes > maxBytes) {
      throw new Error("공개 파생본 입력 크기가 상한을 초과했습니다.");
    }

    chunks.push(
      Buffer.from(
        chunk.buffer,
        chunk.byteOffset,
        chunk.byteLength,
      ),
    );
  }

  if (totalBytes === 0) {
    throw new Error("공개 파생본 입력이 비어 있습니다.");
  }

  return Buffer.concat(chunks, totalBytes);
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
