import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

import { BoundedByteReader } from "./bounded-byte-reader.js";

export interface PsdStructureValidatorOptions {
  maxColorModeBytes?: number;
  maxDecodedBytes?: number;
  maxHeight?: number;
  maxLayerMaskBytes?: number;
  maxPixels?: number;
  maxResourceBlocks?: number;
  maxResourceBytes?: number;
  maxRleRows?: number;
  maxStreamBytes?: number;
  maxWidth?: number;
}

export class PsdStructureValidator implements VaultFormatValidator {
  readonly contentType = "image/vnd.adobe.photoshop";
  private readonly limits: Required<PsdStructureValidatorOptions>;

  constructor(options: PsdStructureValidatorOptions = {}) {
    this.limits = {
      maxColorModeBytes: positiveInteger(
        options.maxColorModeBytes,
        16 * 1024 * 1024,
        "PSD color mode data 최대 크기",
      ),
      maxDecodedBytes: positiveInteger(
        options.maxDecodedBytes,
        512 * 1024 * 1024,
        "PSD decoded data 최대 크기",
      ),
      maxHeight: positiveInteger(
        options.maxHeight,
        30_000,
        "PSD 최대 높이",
      ),
      maxLayerMaskBytes: positiveInteger(
        options.maxLayerMaskBytes,
        64 * 1024 * 1024,
        "PSD layer/mask 최대 크기",
      ),
      maxPixels: positiveInteger(
        options.maxPixels,
        100_000_000,
        "PSD 최대 픽셀 수",
      ),
      maxResourceBlocks: positiveInteger(
        options.maxResourceBlocks,
        10_000,
        "PSD image resource 최대 수",
      ),
      maxResourceBytes: positiveInteger(
        options.maxResourceBytes,
        64 * 1024 * 1024,
        "PSD image resources 최대 크기",
      ),
      maxRleRows: positiveInteger(
        options.maxRleRows,
        1_000_000,
        "PSD RLE row 최대 수",
      ),
      maxStreamBytes: positiveInteger(
        options.maxStreamBytes,
        100 * 1024 * 1024,
        "PSD 최대 스트림 크기",
      ),
      maxWidth: positiveInteger(
        options.maxWidth,
        30_000,
        "PSD 최대 너비",
      ),
    };
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    try {
      await validatePsd(source, this.limits);
      return {
        validator: "psd-structure-v1",
        verdict: "valid",
      };
    } catch (error) {
      if (error instanceof PsdValidationError) {
        return {
          failureCode: error.failureCode,
          validator: "psd-structure-v1",
          verdict: "invalid",
        };
      }

      throw error;
    }
  }
}

interface PsdHeader {
  channels: number;
  colorMode: number;
  decodedBytes: number;
  depth: number;
  height: number;
  width: number;
}

const PSD_SIGNATURE = "8BPS";
const RESOURCE_SIGNATURE = "8BIM";
const ADDITIONAL_SIGNATURES = new Set(["8BIM", "8B64"]);
const DEPTHS = new Set([1, 8, 16, 32]);
const COLOR_MODES = new Set([0, 1, 2, 3, 4, 7, 8, 9]);

async function validatePsd(
  source: AsyncIterable<Uint8Array>,
  limits: Required<PsdStructureValidatorOptions>,
): Promise<void> {
  const reader = new BoundedByteReader(
    source,
    limits.maxStreamBytes,
    invalid,
  );
  const header = parseHeader(await reader.readExactly(26), limits);
  await validateColorModeSection(reader, header, limits);
  await validateImageResources(reader, limits);
  await validateLayerAndMaskSection(reader, limits);
  await validateCompositeImageData(reader, header, limits);
}

function parseHeader(
  bytes: Uint8Array,
  limits: Required<PsdStructureValidatorOptions>,
): PsdHeader {
  if (
    ascii(bytes.subarray(0, 4)) !== PSD_SIGNATURE ||
    readUint16(bytes.subarray(4, 6)) !== 1 ||
    !bytes.subarray(6, 12).every((value) => value === 0)
  ) {
    invalid("PSD signature, version 또는 reserved field가 올바르지 않습니다.");
  }

  const channels = readUint16(bytes.subarray(12, 14));
  const height = readUint32(bytes.subarray(14, 18));
  const width = readUint32(bytes.subarray(18, 22));
  const depth = readUint16(bytes.subarray(22, 24));
  const colorMode = readUint16(bytes.subarray(24, 26));

  if (
    channels < 1 ||
    channels > 56 ||
    width === 0 ||
    height === 0 ||
    width > limits.maxWidth ||
    height > limits.maxHeight ||
    width > Math.floor(limits.maxPixels / height) ||
    !DEPTHS.has(depth) ||
    !COLOR_MODES.has(colorMode) ||
    (colorMode === 0 && (depth !== 1 || channels !== 1)) ||
    (colorMode === 2 && depth !== 8)
  ) {
    invalid("PSD header의 채널·크기·depth·color mode가 올바르지 않습니다.");
  }

  const rowBytes = Math.ceil((width * depth) / 8);
  const decodedBytes = rowBytes * height * channels;

  if (
    !Number.isSafeInteger(decodedBytes) ||
    decodedBytes > limits.maxDecodedBytes
  ) {
    invalid("PSD decoded data 크기 제한을 초과했습니다.");
  }

  return {
    channels,
    colorMode,
    decodedBytes,
    depth,
    height,
    width,
  };
}

async function validateColorModeSection(
  reader: BoundedByteReader,
  header: PsdHeader,
  limits: Required<PsdStructureValidatorOptions>,
): Promise<void> {
  const length = readUint32(await reader.readExactly(4));

  if (length > limits.maxColorModeBytes) {
    invalid("PSD color mode data 크기 제한을 초과했습니다.");
  }

  if (
    (header.colorMode === 2 && length !== 768) ||
    (header.colorMode === 8 && length === 0) ||
    (header.colorMode !== 2 &&
      header.colorMode !== 8 &&
      length !== 0)
  ) {
    invalid("PSD color mode data 길이가 color mode와 다릅니다.");
  }

  await skip(reader, length);
}

async function validateImageResources(
  reader: BoundedByteReader,
  limits: Required<PsdStructureValidatorOptions>,
): Promise<void> {
  const length = readUint32(await reader.readExactly(4));

  if (length > limits.maxResourceBytes || length % 2 !== 0) {
    invalid("PSD image resources 크기 제한을 초과했습니다.");
  }

  const section = new LimitedSectionReader(reader, length);

  for (let blockCount = 1; section.remaining > 0; blockCount += 1) {
    if (blockCount > limits.maxResourceBlocks) {
      invalid("PSD image resource block 수 제한을 초과했습니다.");
    }

    if (section.remaining < 12) {
      invalid("PSD image resource block header가 불완전합니다.");
    }

    if (ascii(await section.readExactly(4)) !== RESOURCE_SIGNATURE) {
      invalid("PSD image resource signature가 올바르지 않습니다.");
    }

    await section.readExactly(2);
    const nameLength = await section.readByte();
    await section.skip(nameLength);

    if ((1 + nameLength) % 2 !== 0) {
      await requireZeroPadding(section, 1);
    }

    const dataLength = readUint32(await section.readExactly(4));
    await section.skip(dataLength);

    if (dataLength % 2 !== 0) {
      await requireZeroPadding(section, 1);
    }
  }
}

async function validateLayerAndMaskSection(
  reader: BoundedByteReader,
  limits: Required<PsdStructureValidatorOptions>,
): Promise<void> {
  const length = readUint32(await reader.readExactly(4));

  if (length > limits.maxLayerMaskBytes || length % 2 !== 0) {
    invalid("PSD layer/mask section 크기 제한을 초과했습니다.");
  }

  if (length === 0) {
    return;
  }

  const section = new LimitedSectionReader(reader, length);

  if (section.remaining < 8) {
    invalid("PSD layer/mask section이 너무 짧습니다.");
  }

  const layerInfoLength = readUint32(await section.readExactly(4));

  if (layerInfoLength % 2 !== 0) {
    invalid("PSD layer info 길이가 짝수 정렬되지 않았습니다.");
  }

  await section.skip(layerInfoLength);
  const globalMaskLength = readUint32(await section.readExactly(4));
  await section.skip(globalMaskLength);

  while (section.remaining > 0) {
    if (section.remaining < 12) {
      invalid("PSD additional layer info header가 불완전합니다.");
    }

    const signature = ascii(await section.readExactly(4));

    if (!ADDITIONAL_SIGNATURES.has(signature)) {
      invalid("PSD additional layer info signature가 올바르지 않습니다.");
    }

    const key = await section.readExactly(4);

    if (![...key].every((value) => value >= 0x20 && value <= 0x7e)) {
      invalid("PSD additional layer info key가 올바르지 않습니다.");
    }

    const dataLength = readUint32(await section.readExactly(4));
    await section.skip(dataLength);
    await requireZeroPadding(
      section,
      (4 - (dataLength % 4)) % 4,
    );
  }
}

async function validateCompositeImageData(
  reader: BoundedByteReader,
  header: PsdHeader,
  limits: Required<PsdStructureValidatorOptions>,
): Promise<void> {
  const compression = readUint16(await reader.readExactly(2));

  if (compression === 0) {
    await skip(reader, header.decodedBytes);

    if (await reader.hasRemaining()) {
      throw new PsdValidationError(
        "polyglot_suspected",
        "Raw PSD composite image 뒤에 후행 데이터가 있습니다.",
      );
    }

    return;
  }

  if (compression === 1) {
    const rowCount = header.channels * header.height;

    if (rowCount > limits.maxRleRows) {
      invalid("PSD RLE row 수 제한을 초과했습니다.");
    }

    let compressedBytes = 0;
    const rowLengths = new Uint16Array(rowCount);

    for (let row = 0; row < rowCount; row += 1) {
      const rowBytes = readUint16(await reader.readExactly(2));

      if (rowBytes === 0) {
        invalid("PSD RLE row byte count가 0입니다.");
      }

      compressedBytes += rowBytes;
      rowLengths[row] = rowBytes;
    }

    if (
      !Number.isSafeInteger(compressedBytes) ||
      compressedBytes > limits.maxStreamBytes
    ) {
      invalid("PSD RLE payload 크기 제한을 초과했습니다.");
    }

    const decodedRowBytes = Math.ceil(
      (header.width * header.depth) / 8,
    );

    for (const rowLength of rowLengths) {
      const encoded = await reader.readExactly(rowLength);

      if (decodedPackBitsLength(encoded) !== decodedRowBytes) {
        invalid("PSD RLE row가 선언된 픽셀 폭과 다릅니다.");
      }
    }

    if (await reader.hasRemaining()) {
      throw new PsdValidationError(
        "polyglot_suspected",
        "RLE PSD composite image 뒤에 후행 데이터가 있습니다.",
      );
    }

    return;
  }

  if (compression !== 2 && compression !== 3) {
    invalid("지원하지 않는 PSD image compression입니다.");
  }

  const compressedStart = reader.consumedBytes;
  const zlibHeader = await reader.readExactly(2);
  const compressionMethod = (zlibHeader[0] ?? 0) & 0x0f;
  const windowInfo = (zlibHeader[0] ?? 0) >>> 4;
  const hasDictionary = ((zlibHeader[1] ?? 0) & 0x20) !== 0;
  const headerCheck =
    (((zlibHeader[0] ?? 0) << 8) | (zlibHeader[1] ?? 0)) % 31;

  if (
    compressionMethod !== 8 ||
    windowInfo > 7 ||
    hasDictionary ||
    headerCheck !== 0
  ) {
    invalid("PSD ZIP zlib header가 올바르지 않습니다.");
  }

  while ((await reader.readSome(64 * 1024)) !== null) {
    // ZIP payload is bounded but decoded later in the derivative sandbox.
  }

  if (reader.consumedBytes - compressedStart < 6) {
    invalid("PSD ZIP payload가 너무 짧습니다.");
  }
}

class LimitedSectionReader {
  constructor(
    private readonly reader: BoundedByteReader,
    readonly length: number,
  ) {
    this.remaining = length;
  }

  remaining: number;

  async readByte(): Promise<number> {
    return (await this.readExactly(1))[0] ?? 0;
  }

  async readExactly(length: number): Promise<Uint8Array> {
    this.consume(length);
    return this.reader.readExactly(length);
  }

  async skip(length: number): Promise<void> {
    this.consume(length);
    await skip(this.reader, length);
  }

  private consume(length: number): void {
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > this.remaining
    ) {
      invalid("PSD section 내부 길이가 section 경계를 벗어났습니다.");
    }

    this.remaining -= length;
  }
}

async function skip(
  reader: BoundedByteReader,
  length: number,
): Promise<void> {
  let remaining = length;

  while (remaining > 0) {
    const bytes = await reader.readSome(
      Math.min(remaining, 64 * 1024),
    );

    if (!bytes) {
      invalid("PSD section 또는 image data가 중간에 끝났습니다.");
    }

    remaining -= bytes.byteLength;
  }
}

async function requireZeroPadding(
  section: LimitedSectionReader,
  length: number,
): Promise<void> {
  if (length === 0) {
    return;
  }

  const padding = await section.readExactly(length);

  if (!padding.every((value) => value === 0)) {
    invalid("PSD section padding이 0이 아닙니다.");
  }
}

function decodedPackBitsLength(bytes: Uint8Array): number {
  let decodedLength = 0;
  let offset = 0;

  while (offset < bytes.byteLength) {
    const header = bytes[offset] ?? 0;
    offset += 1;

    if (header <= 127) {
      const literalLength = header + 1;

      if (offset + literalLength > bytes.byteLength) {
        invalid("PSD PackBits literal run이 중간에 끝났습니다.");
      }

      decodedLength += literalLength;
      offset += literalLength;
    } else if (header >= 129) {
      if (offset >= bytes.byteLength) {
        invalid("PSD PackBits repeat run이 중간에 끝났습니다.");
      }

      decodedLength += 257 - header;
      offset += 1;
    }
  }

  return decodedLength;
}

function ascii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

function readUint16(bytes: Uint8Array): number {
  if (bytes.byteLength !== 2) {
    invalid("PSD uint16 길이가 올바르지 않습니다.");
  }

  return ((bytes[0] ?? 0) << 8) | (bytes[1] ?? 0);
}

function readUint32(bytes: Uint8Array): number {
  if (bytes.byteLength !== 4) {
    invalid("PSD uint32 길이가 올바르지 않습니다.");
  }

  return (
    (((bytes[0] ?? 0) << 24) |
      ((bytes[1] ?? 0) << 16) |
      ((bytes[2] ?? 0) << 8) |
      (bytes[3] ?? 0)) >>>
    0
  );
}

class PsdValidationError extends Error {
  override readonly name = "PsdValidationError";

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
  throw new PsdValidationError("file_structure_invalid", message);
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
