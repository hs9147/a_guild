import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

import { BoundedByteReader } from "./bounded-byte-reader.js";

export interface PngStructureValidatorOptions {
  maxChunkBytes?: number;
  maxChunks?: number;
  maxHeight?: number;
  maxPixels?: number;
  maxStreamBytes?: number;
  maxWidth?: number;
}

export class PngStructureValidator implements VaultFormatValidator {
  readonly contentType = "image/png";
  private readonly limits: Required<PngStructureValidatorOptions>;

  constructor(options: PngStructureValidatorOptions = {}) {
    this.limits = {
      maxChunkBytes: positiveInteger(
        options.maxChunkBytes,
        64 * 1024 * 1024,
        "PNG 최대 청크 크기",
      ),
      maxChunks: positiveInteger(
        options.maxChunks,
        10_000,
        "PNG 최대 청크 수",
      ),
      maxHeight: positiveInteger(
        options.maxHeight,
        32_768,
        "PNG 최대 높이",
      ),
      maxPixels: positiveInteger(
        options.maxPixels,
        100_000_000,
        "PNG 최대 픽셀 수",
      ),
      maxStreamBytes: positiveInteger(
        options.maxStreamBytes,
        100 * 1024 * 1024,
        "PNG 최대 스트림 크기",
      ),
      maxWidth: positiveInteger(
        options.maxWidth,
        32_768,
        "PNG 최대 너비",
      ),
    };
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    try {
      await validatePng(source, this.limits);
      return {
        validator: "png-structure-v1",
        verdict: "valid",
      };
    } catch (error) {
      if (error instanceof PngValidationError) {
        return {
          failureCode: error.failureCode,
          validator: "png-structure-v1",
          verdict: "invalid",
        };
      }

      throw error;
    }
  }
}

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const CRITICAL_CHUNKS = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);

interface PngState {
  bitDepth: number;
  colorType: number;
  idatEnded: boolean;
  seenIdat: boolean;
  seenIhdr: boolean;
  seenPlte: boolean;
}

async function validatePng(
  source: AsyncIterable<Uint8Array>,
  limits: Required<PngStructureValidatorOptions>,
): Promise<void> {
  const reader = new BoundedByteReader(
    source,
    limits.maxStreamBytes,
    invalid,
  );
  const signature = await reader.readExactly(PNG_SIGNATURE.byteLength);

  if (!equalBytes(signature, PNG_SIGNATURE)) {
    invalid("PNG signature가 올바르지 않습니다.");
  }

  const state: PngState = {
    bitDepth: 0,
    colorType: -1,
    idatEnded: false,
    seenIdat: false,
    seenIhdr: false,
    seenPlte: false,
  };

  for (let chunkCount = 1; ; chunkCount += 1) {
    if (chunkCount > limits.maxChunks) {
      invalid("PNG 청크 수 제한을 초과했습니다.");
    }

    const length = toUint32(await reader.readExactly(4));

    if (length > 0x7fff_ffff || length > limits.maxChunkBytes) {
      invalid("PNG 청크 크기 제한을 초과했습니다.");
    }

    const typeBytes = await reader.readExactly(4);
    const type = parseChunkType(typeBytes);

    if (chunkCount === 1 && type !== "IHDR") {
      invalid("PNG 첫 청크가 IHDR이 아닙니다.");
    }

    if (isCritical(typeBytes) && !CRITICAL_CHUNKS.has(type)) {
      invalid("알 수 없는 PNG critical 청크입니다.");
    }

    let crc = updateCrc(0xffff_ffff, typeBytes);
    let ihdr: Uint8Array | undefined;

    if (type === "IHDR") {
      if (length !== 13) {
        invalid("PNG IHDR 길이가 올바르지 않습니다.");
      }

      ihdr = await reader.readExactly(length);
      crc = updateCrc(crc, ihdr);
    } else {
      let remaining = length;

      while (remaining > 0) {
        const bytes = await reader.readSome(
          Math.min(remaining, 64 * 1024),
        );

        if (!bytes) {
          invalid("PNG 청크 데이터가 중간에 끝났습니다.");
        }

        crc = updateCrc(crc, bytes);
        remaining -= bytes.byteLength;
      }
    }

    const expectedCrc = toUint32(await reader.readExactly(4));
    const actualCrc = (crc ^ 0xffff_ffff) >>> 0;

    if (actualCrc !== expectedCrc) {
      invalid("PNG 청크 CRC가 올바르지 않습니다.");
    }

    validateChunk(type, length, ihdr, state, limits);

    if (type === "IEND") {
      if (await reader.hasRemaining()) {
        throw new PngValidationError(
          "polyglot_suspected",
          "PNG IEND 뒤에 후행 데이터가 있습니다.",
        );
      }

      return;
    }
  }
}

function validateChunk(
  type: string,
  length: number,
  ihdr: Uint8Array | undefined,
  state: PngState,
  limits: Required<PngStructureValidatorOptions>,
): void {
  if (type === "IHDR") {
    if (state.seenIhdr || !ihdr) {
      invalid("PNG IHDR 청크가 중복되었습니다.");
    }

    validateIhdr(ihdr, state, limits);
    state.seenIhdr = true;
    return;
  }

  if (!state.seenIhdr) {
    invalid("PNG IHDR 이전에 다른 청크가 있습니다.");
  }

  if (type === "PLTE") {
    if (state.seenPlte || state.seenIdat) {
      invalid("PNG PLTE 청크 순서가 올바르지 않습니다.");
    }

    if (
      length === 0 ||
      length > 768 ||
      length % 3 !== 0 ||
      state.colorType === 0 ||
      state.colorType === 4
    ) {
      invalid("PNG PLTE 청크가 올바르지 않습니다.");
    }

    if (
      state.colorType === 3 &&
      length / 3 > 2 ** state.bitDepth
    ) {
      invalid("PNG palette 항목 수가 bit depth를 초과했습니다.");
    }

    state.seenPlte = true;
    return;
  }

  if (type === "IDAT") {
    if (state.idatEnded) {
      invalid("PNG IDAT 청크가 연속되지 않았습니다.");
    }

    if (state.colorType === 3 && !state.seenPlte) {
      invalid("인덱스 PNG에 PLTE 청크가 없습니다.");
    }

    state.seenIdat = true;
    return;
  }

  if (state.seenIdat) {
    state.idatEnded = true;
  }

  if (type === "IEND") {
    if (length !== 0 || !state.seenIdat) {
      invalid("PNG IEND 또는 IDAT 구성이 올바르지 않습니다.");
    }
  }
}

function validateIhdr(
  data: Uint8Array,
  state: PngState,
  limits: Required<PngStructureValidatorOptions>,
): void {
  const width = toUint32(data.subarray(0, 4));
  const height = toUint32(data.subarray(4, 8));
  const bitDepth = data[8] ?? -1;
  const colorType = data[9] ?? -1;
  const compressionMethod = data[10] ?? -1;
  const filterMethod = data[11] ?? -1;
  const interlaceMethod = data[12] ?? -1;
  const allowedBitDepths = BIT_DEPTHS_BY_COLOR_TYPE.get(colorType);

  if (
    width === 0 ||
    height === 0 ||
    width > limits.maxWidth ||
    height > limits.maxHeight ||
    width > Math.floor(limits.maxPixels / height)
  ) {
    invalid("PNG 이미지 크기 제한을 초과했습니다.");
  }

  if (!allowedBitDepths?.has(bitDepth)) {
    invalid("PNG color type과 bit depth 조합이 올바르지 않습니다.");
  }

  if (
    compressionMethod !== 0 ||
    filterMethod !== 0 ||
    (interlaceMethod !== 0 && interlaceMethod !== 1)
  ) {
    invalid("PNG 압축·필터·인터레이스 방식이 올바르지 않습니다.");
  }

  state.bitDepth = bitDepth;
  state.colorType = colorType;
}

const BIT_DEPTHS_BY_COLOR_TYPE = new Map<number, ReadonlySet<number>>([
  [0, new Set([1, 2, 4, 8, 16])],
  [2, new Set([8, 16])],
  [3, new Set([1, 2, 4, 8])],
  [4, new Set([8, 16])],
  [6, new Set([8, 16])],
]);

class PngValidationError extends Error {
  override readonly name = "PngValidationError";

  constructor(
    readonly failureCode:
      | "file_structure_invalid"
      | "polyglot_suspected",
    message: string,
  ) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new PngValidationError("file_structure_invalid", message);
}

function parseChunkType(bytes: Uint8Array): string {
  if (
    bytes.byteLength !== 4 ||
    ![...bytes].every(
      (value) =>
        (value >= 0x41 && value <= 0x5a) ||
        (value >= 0x61 && value <= 0x7a),
    ) ||
    ((bytes[2] ?? 0) & 0x20) !== 0
  ) {
    invalid("PNG 청크 이름이 올바르지 않습니다.");
  }

  return String.fromCharCode(
    bytes[0] ?? 0,
    bytes[1] ?? 0,
    bytes[2] ?? 0,
    bytes[3] ?? 0,
  );
}

function isCritical(typeBytes: Uint8Array): boolean {
  return ((typeBytes[0] ?? 0) & 0x20) === 0;
}

function toUint32(bytes: Uint8Array): number {
  if (bytes.byteLength !== 4) {
    invalid("PNG 32-bit 정수 길이가 올바르지 않습니다.");
  }

  return (
    (((bytes[0] ?? 0) << 24) |
      ((bytes[1] ?? 0) << 16) |
      ((bytes[2] ?? 0) << 8) |
      (bytes[3] ?? 0)) >>>
    0
  );
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength &&
    left.every((value, index) => value === right[index])
  );
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;

  for (let bit = 0; bit < 8; bit += 1) {
    value =
      (value & 1) !== 0
        ? (0xedb8_8320 ^ (value >>> 1)) >>> 0
        : value >>> 1;
  }

  return value >>> 0;
});

function updateCrc(crc: number, bytes: Uint8Array): number {
  let value = crc >>> 0;

  for (const byte of bytes) {
    value =
      (CRC_TABLE[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
  }

  return value >>> 0;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  field: string,
): number {
  const candidate = value ?? fallback;

  if (!Number.isSafeInteger(candidate) || candidate <= 0) {
    throw new Error(`${field}가 올바르지 않습니다.`);
  }

  return candidate;
}
