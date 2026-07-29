import { inflateSync } from "node:zlib";

import type {
  VaultDerivativeTransformer,
  VaultDerivativeTransformResult,
} from "@artist-guild/domain";
import sharp from "sharp";

import { PsdStructureValidator } from "./psd-structure-validator.js";

export interface PsdDerivativeTransformerOptions {
  maxDecodedBytes?: number;
  maxDimension?: number;
  maxInputBytes?: number;
  maxOutputBytes?: number;
  maxSourcePixels?: number;
  timeoutMs?: number;
}

interface CompositeImage {
  channels: number;
  colorMode: number;
  colorModeData: Buffer;
  compression: number;
  depth: number;
  height: number;
  payload: Buffer;
  width: number;
}

const PSD_CONTENT_TYPE = "image/vnd.adobe.photoshop";
const SUPPORTED_COLOR_MODES = new Set([1, 2, 3]);

export class PsdDerivativeTransformer
  implements VaultDerivativeTransformer
{
  private readonly maxDecodedBytes: number;
  private readonly maxDimension: number;
  private readonly maxInputBytes: number;
  private readonly maxOutputBytes: number;
  private readonly maxSourcePixels: number;
  private readonly timeoutSeconds: number;

  constructor(options: PsdDerivativeTransformerOptions = {}) {
    this.maxDecodedBytes = positiveInteger(
      options.maxDecodedBytes,
      128 * 1024 * 1024,
      "PSD 파생본 decoded data 크기",
    );
    this.maxDimension = positiveInteger(
      options.maxDimension,
      2_048,
      "PSD 파생본 최대 길이",
    );
    this.maxInputBytes = positiveInteger(
      options.maxInputBytes,
      100 * 1024 * 1024,
      "PSD 파생본 입력 크기",
    );
    this.maxOutputBytes = positiveInteger(
      options.maxOutputBytes,
      16 * 1024 * 1024,
      "PSD 파생본 출력 크기",
    );
    this.maxSourcePixels = positiveInteger(
      options.maxSourcePixels,
      25_000_000,
      "PSD 파생본 원본 픽셀 수",
    );
    this.timeoutSeconds = Math.max(
      1,
      Math.ceil(
        positiveInteger(
          options.timeoutMs,
          30_000,
          "PSD 파생본 처리 timeout",
        ) / 1_000,
      ),
    );
  }

  supports(contentType: string): boolean {
    return normalizeContentType(contentType) === PSD_CONTENT_TYPE;
  }

  async transform(
    contentType: string,
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultDerivativeTransformResult | null> {
    if (!this.supports(contentType)) {
      throw new Error(
        "PSD 파생본 변환기가 지원하지 않는 Content-Type입니다.",
      );
    }

    const input = await readBounded(source, this.maxInputBytes);
    const validation = await new PsdStructureValidator({
      maxStreamBytes: this.maxInputBytes,
    }).validate(singleChunk(input));

    if (validation.verdict !== "valid") {
      throw new Error(
        `PSD 파생본 입력 구조가 올바르지 않습니다: ${
          validation.failureCode ?? "invalid_format"
        }`,
      );
    }

    const image = parseCompositeImage(input);
    const sourcePixels = image.width * image.height;
    const decodedBytes =
      sourcePixels * image.channels;

    if (
      image.depth !== 8 ||
      !SUPPORTED_COLOR_MODES.has(image.colorMode) ||
      !hasRequiredChannels(image) ||
      sourcePixels > this.maxSourcePixels ||
      decodedBytes > this.maxDecodedBytes
    ) {
      return null;
    }

    const planes = decodeCompositePlanes(image, decodedBytes);
    const rgba = convertToRgba(image, planes);
    const { data, info } = await sharp(rgba, {
      limitInputPixels: this.maxSourcePixels,
      raw: {
        channels: 4,
        height: image.height,
        width: image.width,
      },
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
      throw new Error("PSD 파생본 출력 크기가 올바르지 않습니다.");
    }

    return {
      body: data,
      contentType: "image/webp",
      height: info.height,
      processor: "psd-composite-webp-v1",
      width: info.width,
    };
  }
}

async function* singleChunk(
  bytes: Uint8Array,
): AsyncIterable<Uint8Array> {
  yield bytes;
}

function parseCompositeImage(input: Buffer): CompositeImage {
  const channels = input.readUInt16BE(12);
  const height = input.readUInt32BE(14);
  const width = input.readUInt32BE(18);
  const depth = input.readUInt16BE(22);
  const colorMode = input.readUInt16BE(24);
  let offset = 26;

  const colorModeLength = input.readUInt32BE(offset);
  offset += 4;
  const colorModeData = input.subarray(
    offset,
    offset + colorModeLength,
  );
  offset += colorModeLength;

  const resourceLength = input.readUInt32BE(offset);
  offset += 4 + resourceLength;
  const layerMaskLength = input.readUInt32BE(offset);
  offset += 4 + layerMaskLength;
  const compression = input.readUInt16BE(offset);
  offset += 2;

  return {
    channels,
    colorMode,
    colorModeData,
    compression,
    depth,
    height,
    payload: input.subarray(offset),
    width,
  };
}

function hasRequiredChannels(image: CompositeImage): boolean {
  if (image.colorMode === 3) {
    return image.channels >= 3;
  }

  return image.channels >= 1;
}

function decodeCompositePlanes(
  image: CompositeImage,
  decodedBytes: number,
): Buffer {
  if (image.compression === 0) {
    if (image.payload.byteLength !== decodedBytes) {
      throw new Error("PSD Raw composite 크기가 올바르지 않습니다.");
    }

    return Buffer.from(image.payload);
  }

  if (image.compression === 1) {
    return decodeRle(image, decodedBytes);
  }

  if (image.compression === 2 || image.compression === 3) {
    let decoded: Buffer;

    try {
      decoded = inflateSync(image.payload, {
        maxOutputLength: decodedBytes,
      });
    } catch (error) {
      throw new Error(
        "PSD ZIP composite 압축 해제에 실패했습니다.",
        { cause: error },
      );
    }

    if (decoded.byteLength !== decodedBytes) {
      throw new Error("PSD ZIP composite 크기가 올바르지 않습니다.");
    }

    if (image.compression === 3) {
      reverseBytePrediction(decoded, image.width);
    }

    return decoded;
  }

  throw new Error("PSD composite 압축 방식이 올바르지 않습니다.");
}

function decodeRle(
  image: CompositeImage,
  decodedBytes: number,
): Buffer {
  const rowCount = image.channels * image.height;
  const tableBytes = rowCount * 2;

  if (image.payload.byteLength < tableBytes) {
    throw new Error("PSD RLE row table이 불완전합니다.");
  }

  const output = Buffer.allocUnsafe(decodedBytes);
  let inputOffset = tableBytes;
  let outputOffset = 0;

  for (let row = 0; row < rowCount; row += 1) {
    const rowLength = image.payload.readUInt16BE(row * 2);
    const rowEnd = inputOffset + rowLength;

    if (rowEnd > image.payload.byteLength) {
      throw new Error("PSD RLE row가 입력 범위를 벗어났습니다.");
    }

    decodePackBitsRow(
      image.payload,
      inputOffset,
      rowEnd,
      output,
      outputOffset,
      image.width,
    );
    inputOffset = rowEnd;
    outputOffset += image.width;
  }

  if (
    inputOffset !== image.payload.byteLength ||
    outputOffset !== decodedBytes
  ) {
    throw new Error("PSD RLE composite 크기가 올바르지 않습니다.");
  }

  return output;
}

function decodePackBitsRow(
  input: Buffer,
  start: number,
  end: number,
  output: Buffer,
  outputStart: number,
  expectedBytes: number,
): void {
  let inputOffset = start;
  let outputOffset = outputStart;
  const outputEnd = outputStart + expectedBytes;

  while (inputOffset < end) {
    const control = input[inputOffset] ?? 128;
    inputOffset += 1;

    if (control <= 127) {
      const literalLength = control + 1;

      if (
        inputOffset + literalLength > end ||
        outputOffset + literalLength > outputEnd
      ) {
        throw new Error("PSD RLE literal run이 올바르지 않습니다.");
      }

      input.copy(
        output,
        outputOffset,
        inputOffset,
        inputOffset + literalLength,
      );
      inputOffset += literalLength;
      outputOffset += literalLength;
      continue;
    }

    if (control === 128) {
      continue;
    }

    const repeatLength = 257 - control;

    if (
      inputOffset >= end ||
      outputOffset + repeatLength > outputEnd
    ) {
      throw new Error("PSD RLE repeat run이 올바르지 않습니다.");
    }

    output.fill(
      input[inputOffset] ?? 0,
      outputOffset,
      outputOffset + repeatLength,
    );
    inputOffset += 1;
    outputOffset += repeatLength;
  }

  if (outputOffset !== outputEnd) {
    throw new Error("PSD RLE row decoded 크기가 올바르지 않습니다.");
  }
}

function reverseBytePrediction(
  decoded: Buffer,
  rowBytes: number,
): void {
  for (
    let rowOffset = 0;
    rowOffset < decoded.byteLength;
    rowOffset += rowBytes
  ) {
    const rowEnd = rowOffset + rowBytes;

    for (
      let offset = rowOffset + 1;
      offset < rowEnd;
      offset += 1
    ) {
      decoded[offset] =
        ((decoded[offset] ?? 0) + (decoded[offset - 1] ?? 0)) &
        0xff;
    }
  }
}

function convertToRgba(
  image: CompositeImage,
  planes: Buffer,
): Buffer {
  const pixels = image.width * image.height;
  const output = Buffer.allocUnsafe(pixels * 4);
  const alphaPlane =
    image.colorMode === 3 ? 3 : 1;

  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const target = pixel * 4;

    if (image.colorMode === 3) {
      output[target] = planes[pixel] ?? 0;
      output[target + 1] = planes[pixels + pixel] ?? 0;
      output[target + 2] = planes[pixels * 2 + pixel] ?? 0;
    } else if (image.colorMode === 1) {
      const gray = planes[pixel] ?? 0;
      output[target] = gray;
      output[target + 1] = gray;
      output[target + 2] = gray;
    } else {
      const index = planes[pixel] ?? 0;
      output[target] = image.colorModeData[index] ?? 0;
      output[target + 1] =
        image.colorModeData[256 + index] ?? 0;
      output[target + 2] =
        image.colorModeData[512 + index] ?? 0;
    }

    output[target + 3] =
      image.channels > alphaPlane
        ? (planes[pixels * alphaPlane + pixel] ?? 255)
        : 255;
  }

  return output;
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
      throw new Error("PSD 파생본 입력 크기가 상한을 초과했습니다.");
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
    throw new Error("PSD 파생본 입력이 비어 있습니다.");
  }

  return Buffer.concat(chunks, totalBytes);
}

function normalizeContentType(value: string): string {
  return value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  label: string,
): number {
  const resolved = value ?? fallback;

  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    throw new Error(`${label}는 양의 정수여야 합니다.`);
  }

  return resolved;
}
