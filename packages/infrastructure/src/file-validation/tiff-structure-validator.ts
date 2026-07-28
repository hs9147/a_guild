import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

import { BoundedByteReader } from "./bounded-byte-reader.js";

export interface TiffStructureValidatorOptions {
  maxEntryValueBytes?: number;
  maxHeight?: number;
  maxIfdEntries?: number;
  maxIfds?: number;
  maxPixels?: number;
  maxStreamBytes?: number;
  maxWidth?: number;
}

export class TiffStructureValidator implements VaultFormatValidator {
  readonly contentType = "image/tiff";
  private readonly limits: Required<TiffStructureValidatorOptions>;

  constructor(options: TiffStructureValidatorOptions = {}) {
    this.limits = {
      maxEntryValueBytes: positiveInteger(
        options.maxEntryValueBytes,
        64 * 1024 * 1024,
        "TIFF entry value 최대 크기",
      ),
      maxHeight: positiveInteger(
        options.maxHeight,
        32_768,
        "TIFF 최대 높이",
      ),
      maxIfdEntries: positiveInteger(
        options.maxIfdEntries,
        4_096,
        "TIFF IFD entry 최대 수",
      ),
      maxIfds: positiveInteger(
        options.maxIfds,
        64,
        "TIFF IFD 최대 수",
      ),
      maxPixels: positiveInteger(
        options.maxPixels,
        100_000_000,
        "TIFF 최대 픽셀 수",
      ),
      maxStreamBytes: positiveInteger(
        options.maxStreamBytes,
        100 * 1024 * 1024,
        "TIFF 최대 스트림 크기",
      ),
      maxWidth: positiveInteger(
        options.maxWidth,
        32_768,
        "TIFF 최대 너비",
      ),
    };
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    try {
      await validateTiff(source, this.limits);
      return {
        validator: "tiff-structure-v1",
        verdict: "valid",
      };
    } catch (error) {
      if (error instanceof TiffValidationError) {
        return {
          failureCode: error.failureCode,
          validator: "tiff-structure-v1",
          verdict: "invalid",
        };
      }

      throw error;
    }
  }
}

type ByteOrder = "big" | "little";

interface ByteRange {
  end: number;
  start: number;
}

interface TiffEntry {
  count: number;
  inlineValue: number | null;
  tag: number;
  type: number;
}

const TYPE_SIZES = new Map<number, number>([
  [1, 1],
  [2, 1],
  [3, 2],
  [4, 4],
  [5, 8],
  [6, 1],
  [7, 1],
  [8, 2],
  [9, 4],
  [10, 8],
  [11, 4],
  [12, 8],
]);
const SUPPORTED_COMPRESSIONS = new Set([
  1, 5, 6, 7, 8, 32_773,
]);

async function validateTiff(
  source: AsyncIterable<Uint8Array>,
  limits: Required<TiffStructureValidatorOptions>,
): Promise<void> {
  const reader = new BoundedByteReader(
    source,
    limits.maxStreamBytes,
    invalid,
  );
  const header = await reader.readExactly(8);
  const order = parseByteOrder(header.subarray(0, 2));

  if (readUint16(header.subarray(2, 4), order) !== 42) {
    invalid("Classic TIFF magic 42가 없습니다.");
  }

  let ifdOffset = readUint32(header.subarray(4, 8), order);

  if (ifdOffset < 8 || ifdOffset % 2 !== 0) {
    invalid("TIFF 첫 IFD offset이 올바르지 않습니다.");
  }

  const externalValueRanges: ByteRange[] = [];
  const ifdRanges: ByteRange[] = [];

  for (let ifdCount = 1; ifdOffset !== 0; ifdCount += 1) {
    if (ifdCount > limits.maxIfds) {
      invalid("TIFF IFD 수 제한을 초과했습니다.");
    }

    if (ifdOffset < reader.consumedBytes || ifdOffset % 2 !== 0) {
      invalid("TIFF IFD chain이 역방향이거나 정렬되지 않았습니다.");
    }

    await skipTo(reader, ifdOffset);
    const ifdStart = reader.consumedBytes;
    const entryCount = readUint16(
      await reader.readExactly(2),
      order,
    );

    if (entryCount === 0 || entryCount > limits.maxIfdEntries) {
      invalid("TIFF IFD entry 수가 올바르지 않습니다.");
    }

    const entries = new Map<number, TiffEntry>();
    let previousTag = -1;

    for (let index = 0; index < entryCount; index += 1) {
      const raw = await reader.readExactly(12);
      const entry = parseEntry(
        raw,
        order,
        limits,
        externalValueRanges,
      );

      if (entry.tag <= previousTag) {
        invalid("TIFF IFD tag가 오름차순이 아니거나 중복되었습니다.");
      }

      entries.set(entry.tag, entry);
      previousTag = entry.tag;
    }

    const nextIfdOffset = readUint32(
      await reader.readExactly(4),
      order,
    );
    ifdRanges.push({
      end: reader.consumedBytes,
      start: ifdStart,
    });
    validateImageDirectory(
      entries,
      limits,
      externalValueRanges,
    );

    if (
      nextIfdOffset !== 0 &&
      (nextIfdOffset < reader.consumedBytes ||
        nextIfdOffset % 2 !== 0)
    ) {
      invalid("TIFF 다음 IFD offset이 올바르지 않습니다.");
    }

    ifdOffset = nextIfdOffset;
  }

  await drain(reader);
  const fileSize = reader.consumedBytes;

  for (const range of externalValueRanges) {
    if (
      range.start < 8 ||
      range.end > fileSize ||
      range.end < range.start ||
      ifdRanges.some((ifd) => overlaps(range, ifd))
    ) {
      invalid("TIFF external value offset이 파일 경계를 벗어났습니다.");
    }
  }
}

function parseEntry(
  raw: Uint8Array,
  order: ByteOrder,
  limits: Required<TiffStructureValidatorOptions>,
  externalValueRanges: ByteRange[],
): TiffEntry {
  const tag = readUint16(raw.subarray(0, 2), order);
  const type = readUint16(raw.subarray(2, 4), order);
  const count = readUint32(raw.subarray(4, 8), order);
  const typeSize = TYPE_SIZES.get(type);

  if (!typeSize || count === 0) {
    invalid("TIFF IFD entry type 또는 count가 올바르지 않습니다.");
  }

  const valueBytes = typeSize * count;

  if (
    !Number.isSafeInteger(valueBytes) ||
    valueBytes > limits.maxEntryValueBytes
  ) {
    invalid("TIFF IFD entry value 크기 제한을 초과했습니다.");
  }

  let inlineValue: number | null = null;

  if (valueBytes <= 4) {
    if (count === 1 && (type === 3 || type === 4)) {
      inlineValue =
        type === 3
          ? readUint16(raw.subarray(8, 10), order)
          : readUint32(raw.subarray(8, 12), order);
    }
  } else {
    const valueOffset = readUint32(raw.subarray(8, 12), order);

    if (valueOffset % 2 !== 0) {
      invalid("TIFF external value offset이 정렬되지 않았습니다.");
    }

    externalValueRanges.push({
      end: valueOffset + valueBytes,
      start: valueOffset,
    });
  }

  return { count, inlineValue, tag, type };
}

function validateImageDirectory(
  entries: ReadonlyMap<number, TiffEntry>,
  limits: Required<TiffStructureValidatorOptions>,
  referencedRanges: ByteRange[],
): void {
  const width = requiredScalar(entries, 256, "ImageWidth");
  const height = requiredScalar(entries, 257, "ImageLength");

  if (
    width === 0 ||
    height === 0 ||
    width > limits.maxWidth ||
    height > limits.maxHeight ||
    width > Math.floor(limits.maxPixels / height)
  ) {
    invalid("TIFF 이미지 크기 제한을 초과했습니다.");
  }

  const compression = optionalScalar(entries, 259) ?? 1;
  const samplesPerPixel = optionalScalar(entries, 277) ?? 1;
  const photometric = requiredScalar(
    entries,
    262,
    "PhotometricInterpretation",
  );
  const planarConfiguration = optionalScalar(entries, 284) ?? 1;
  const orientation = optionalScalar(entries, 274) ?? 1;

  if (
    !SUPPORTED_COMPRESSIONS.has(compression) ||
    samplesPerPixel === 0 ||
    samplesPerPixel > 8 ||
    photometric > 6 ||
    (planarConfiguration !== 1 && planarConfiguration !== 2) ||
    orientation < 1 ||
    orientation > 8
  ) {
    invalid("TIFF baseline image tag 값이 올바르지 않습니다.");
  }

  const bitsPerSample = entries.get(258);

  if (
    bitsPerSample &&
    (bitsPerSample.type !== 3 ||
      (bitsPerSample.count !== 1 &&
        bitsPerSample.count !== samplesPerPixel))
  ) {
    invalid("TIFF BitsPerSample type/count가 sample 수와 다릅니다.");
  }

  const stripOffsets = entries.get(273);
  const stripByteCounts = entries.get(279);
  const tileOffsets = entries.get(324);
  const tileByteCounts = entries.get(325);
  const hasStrips =
    stripOffsets !== undefined && stripByteCounts !== undefined;
  const hasTiles =
    tileOffsets !== undefined && tileByteCounts !== undefined;

  if (
    hasStrips === hasTiles ||
    (stripOffsets && !isOffsetArray(stripOffsets)) ||
    (stripByteCounts && !isOffsetArray(stripByteCounts)) ||
    (tileOffsets && !isOffsetArray(tileOffsets)) ||
    (tileByteCounts && !isOffsetArray(tileByteCounts)) ||
    (hasStrips &&
      stripOffsets.count !== stripByteCounts.count) ||
    (hasTiles && tileOffsets.count !== tileByteCounts.count)
  ) {
    invalid("TIFF strip 또는 tile offset/count 구성이 올바르지 않습니다.");
  }

  if (hasTiles) {
    const tileWidth = requiredScalar(entries, 322, "TileWidth");
    const tileLength = requiredScalar(entries, 323, "TileLength");

    if (tileWidth === 0 || tileLength === 0) {
      invalid("TIFF tile 크기가 0입니다.");
    }
  }

  const rowsPerStrip = optionalScalar(entries, 278);

  if (rowsPerStrip !== null && rowsPerStrip === 0) {
    invalid("TIFF RowsPerStrip 값이 0입니다.");
  }

  const dataOffsets = hasStrips ? stripOffsets : tileOffsets;
  const dataByteCounts = hasStrips
    ? stripByteCounts
    : tileByteCounts;

  if (!dataOffsets || !dataByteCounts) {
    invalid("TIFF strip 또는 tile 데이터 참조가 없습니다.");
  }

  if (
    dataOffsets.count === 1 &&
    dataByteCounts.count === 1 &&
    dataOffsets.inlineValue !== null &&
    dataByteCounts.inlineValue !== null
  ) {
    if (dataByteCounts.inlineValue === 0) {
      invalid("TIFF strip 또는 tile byte count가 0입니다.");
    }

    referencedRanges.push({
      end: dataOffsets.inlineValue + dataByteCounts.inlineValue,
      start: dataOffsets.inlineValue,
    });
  }
}

function requiredScalar(
  entries: ReadonlyMap<number, TiffEntry>,
  tag: number,
  name: string,
): number {
  const value = optionalScalar(entries, tag);

  if (value === null) {
    invalid(`TIFF ${name} scalar가 없습니다.`);
  }

  return value;
}

function optionalScalar(
  entries: ReadonlyMap<number, TiffEntry>,
  tag: number,
): number | null {
  const entry = entries.get(tag);

  if (!entry) {
    return null;
  }

  if (
    entry.count !== 1 ||
    (entry.type !== 3 && entry.type !== 4) ||
    entry.inlineValue === null
  ) {
    invalid(`TIFF scalar tag ${tag} 구성이 올바르지 않습니다.`);
  }

  return entry.inlineValue;
}

function isOffsetArray(entry: TiffEntry): boolean {
  return entry.type === 3 || entry.type === 4;
}

async function skipTo(
  reader: BoundedByteReader,
  offset: number,
): Promise<void> {
  let remaining = offset - reader.consumedBytes;

  while (remaining > 0) {
    const bytes = await reader.readSome(
      Math.min(remaining, 64 * 1024),
    );

    if (!bytes) {
      invalid("TIFF IFD offset 이전에 파일이 끝났습니다.");
    }

    remaining -= bytes.byteLength;
  }
}

async function drain(reader: BoundedByteReader): Promise<void> {
  while ((await reader.readSome(64 * 1024)) !== null) {
    // The bounded reader accounts for total bytes without retaining them.
  }
}

function parseByteOrder(bytes: Uint8Array): ByteOrder {
  if (bytes[0] === 0x49 && bytes[1] === 0x49) {
    return "little";
  }

  if (bytes[0] === 0x4d && bytes[1] === 0x4d) {
    return "big";
  }

  invalid("TIFF byte order marker가 올바르지 않습니다.");
}

function readUint16(
  bytes: Uint8Array,
  order: ByteOrder,
): number {
  if (bytes.byteLength !== 2) {
    invalid("TIFF uint16 길이가 올바르지 않습니다.");
  }

  return order === "little"
    ? (bytes[0] ?? 0) | ((bytes[1] ?? 0) << 8)
    : ((bytes[0] ?? 0) << 8) | (bytes[1] ?? 0);
}

function readUint32(
  bytes: Uint8Array,
  order: ByteOrder,
): number {
  if (bytes.byteLength !== 4) {
    invalid("TIFF uint32 길이가 올바르지 않습니다.");
  }

  if (order === "little") {
    return (
      ((bytes[0] ?? 0) |
        ((bytes[1] ?? 0) << 8) |
        ((bytes[2] ?? 0) << 16) |
        ((bytes[3] ?? 0) << 24)) >>>
      0
    );
  }

  return (
    (((bytes[0] ?? 0) << 24) |
      ((bytes[1] ?? 0) << 16) |
      ((bytes[2] ?? 0) << 8) |
      (bytes[3] ?? 0)) >>>
    0
  );
}

function overlaps(left: ByteRange, right: ByteRange): boolean {
  return left.start < right.end && right.start < left.end;
}

class TiffValidationError extends Error {
  override readonly name = "TiffValidationError";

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
  throw new TiffValidationError("file_structure_invalid", message);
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
