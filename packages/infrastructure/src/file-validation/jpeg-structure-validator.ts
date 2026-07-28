import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

import { BoundedByteReader } from "./bounded-byte-reader.js";

export interface JpegStructureValidatorOptions {
  maxHeight?: number;
  maxMarkers?: number;
  maxPixels?: number;
  maxSegmentBytes?: number;
  maxStreamBytes?: number;
  maxWidth?: number;
}

export class JpegStructureValidator implements VaultFormatValidator {
  readonly contentType = "image/jpeg";
  private readonly limits: Required<JpegStructureValidatorOptions>;

  constructor(options: JpegStructureValidatorOptions = {}) {
    this.limits = {
      maxHeight: positiveInteger(
        options.maxHeight,
        32_768,
        "JPEG 최대 높이",
      ),
      maxMarkers: positiveInteger(
        options.maxMarkers,
        10_000,
        "JPEG 최대 marker 수",
      ),
      maxPixels: positiveInteger(
        options.maxPixels,
        100_000_000,
        "JPEG 최대 픽셀 수",
      ),
      maxSegmentBytes: positiveInteger(
        options.maxSegmentBytes,
        16 * 1024 * 1024,
        "JPEG 최대 segment 크기",
      ),
      maxStreamBytes: positiveInteger(
        options.maxStreamBytes,
        100 * 1024 * 1024,
        "JPEG 최대 스트림 크기",
      ),
      maxWidth: positiveInteger(
        options.maxWidth,
        32_768,
        "JPEG 최대 너비",
      ),
    };
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    try {
      await validateJpeg(source, this.limits);
      return {
        validator: "jpeg-structure-v1",
        verdict: "valid",
      };
    } catch (error) {
      if (error instanceof JpegValidationError) {
        return {
          failureCode: error.failureCode,
          validator: "jpeg-structure-v1",
          verdict: "invalid",
        };
      }

      throw error;
    }
  }
}

interface JpegState {
  frameComponentIds: Set<number>;
  frameMarker: number | null;
  seenDht: boolean;
  seenDqt: boolean;
  seenSof: boolean;
  seenSos: boolean;
}

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const DHT = 0xc4;
const DQT = 0xdb;
const DNL = 0xdc;
const DRI = 0xdd;
const COM = 0xfe;
const SUPPORTED_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2]);

async function validateJpeg(
  source: AsyncIterable<Uint8Array>,
  limits: Required<JpegStructureValidatorOptions>,
): Promise<void> {
  const reader = new BoundedByteReader(
    source,
    limits.maxStreamBytes,
    invalid,
  );
  const signature = await reader.readExactly(2);

  if (signature[0] !== 0xff || signature[1] !== SOI) {
    invalid("JPEG SOI marker가 없습니다.");
  }

  const state: JpegState = {
    frameComponentIds: new Set(),
    frameMarker: null,
    seenDht: false,
    seenDqt: false,
    seenSof: false,
    seenSos: false,
  };
  let pendingMarker: number | undefined;

  for (let markerCount = 1; ; markerCount += 1) {
    if (markerCount > limits.maxMarkers) {
      invalid("JPEG marker 수 제한을 초과했습니다.");
    }

    const marker = pendingMarker ?? (await readMarker(reader));
    pendingMarker = undefined;

    if (marker === EOI) {
      if (!state.seenSos) {
        invalid("JPEG scan 이전에 EOI가 나타났습니다.");
      }

      if (await reader.hasRemaining()) {
        throw new JpegValidationError(
          "polyglot_suspected",
          "JPEG EOI 뒤에 후행 데이터가 있습니다.",
        );
      }

      return;
    }

    if (
      marker === SOI ||
      marker === 0x00 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      invalid("JPEG marker 위치가 올바르지 않습니다.");
    }

    if (marker === 0x01) {
      continue;
    }

    if (!isSupportedSegmentMarker(marker)) {
      invalid("지원하지 않는 JPEG marker입니다.");
    }

    const data = await readSegment(reader, marker, limits);

    if (SUPPORTED_SOF_MARKERS.has(marker)) {
      validateFrameHeader(marker, data, state, limits);
    } else if (isSofMarker(marker)) {
      invalid("지원하지 않는 JPEG coding process입니다.");
    } else if (marker === DQT) {
      validateQuantizationTables(data);
      state.seenDqt = true;
    } else if (marker === DHT) {
      validateHuffmanTables(data);
      state.seenDht = true;
    } else if (marker === DRI || marker === DNL) {
      if (data.byteLength !== 2) {
        invalid("JPEG 고정 길이 marker segment가 올바르지 않습니다.");
      }
    } else if (marker === SOS) {
      validateScanHeader(data, state);
      state.seenSos = true;
      pendingMarker = await scanEntropyData(reader);
    }
  }
}

async function readMarker(reader: BoundedByteReader): Promise<number> {
  if ((await reader.readByte()) !== 0xff) {
    invalid("JPEG marker prefix가 올바르지 않습니다.");
  }

  let marker = await reader.readByte();

  while (marker === 0xff) {
    marker = await reader.readByte();
  }

  if (marker === 0x00) {
    invalid("JPEG scan 밖에 stuffed byte가 있습니다.");
  }

  return marker;
}

async function scanEntropyData(
  reader: BoundedByteReader,
): Promise<number> {
  let seenEntropyByte = false;

  for (;;) {
    if ((await reader.readByte()) !== 0xff) {
      seenEntropyByte = true;
      continue;
    }

    let marker = await reader.readByte();

    while (marker === 0xff) {
      marker = await reader.readByte();
    }

    if (marker === 0x00) {
      seenEntropyByte = true;
      continue;
    }

    if (marker >= 0xd0 && marker <= 0xd7) {
      if (!seenEntropyByte) {
        invalid("JPEG entropy data 이전에 restart marker가 있습니다.");
      }

      continue;
    }

    if (!seenEntropyByte) {
      invalid("JPEG scan의 entropy data가 비어 있습니다.");
    }

    return marker;
  }
}

async function readSegment(
  reader: BoundedByteReader,
  marker: number,
  limits: Required<JpegStructureValidatorOptions>,
): Promise<Uint8Array> {
  const lengthBytes = await reader.readExactly(2);
  const length = toUint16(lengthBytes);

  if (length < 2) {
    invalid("JPEG marker segment 길이가 올바르지 않습니다.");
  }

  const dataLength = length - 2;

  if (dataLength > limits.maxSegmentBytes) {
    invalid("JPEG marker segment 크기 제한을 초과했습니다.");
  }

  const structureLimit = retainedSegmentLimit(marker);

  if (
    structureLimit !== null &&
    dataLength > structureLimit
  ) {
    invalid("JPEG 구조 marker segment가 허용 길이를 초과했습니다.");
  }

  if (
    marker === SOS ||
    marker === DHT ||
    marker === DQT ||
    marker === DNL ||
    marker === DRI ||
    isSofMarker(marker)
  ) {
    return reader.readExactly(dataLength);
  }

  let remaining = dataLength;

  while (remaining > 0) {
    const bytes = await reader.readSome(
      Math.min(remaining, 64 * 1024),
    );

    if (!bytes) {
      invalid("JPEG marker segment가 중간에 끝났습니다.");
    }

    remaining -= bytes.byteLength;
  }

  return new Uint8Array();
}

function validateFrameHeader(
  marker: number,
  data: Uint8Array,
  state: JpegState,
  limits: Required<JpegStructureValidatorOptions>,
): void {
  if (state.seenSof || data.byteLength < 9) {
    invalid("JPEG frame header가 중복되었거나 너무 짧습니다.");
  }

  const precision = data[0] ?? 0;
  const height = toUint16(data.subarray(1, 3));
  const width = toUint16(data.subarray(3, 5));
  const componentCount = data[5] ?? 0;

  if (
    precision !== 8 ||
    componentCount === 0 ||
    componentCount > 4 ||
    data.byteLength !== 6 + componentCount * 3
  ) {
    invalid("JPEG frame header 구성이 올바르지 않습니다.");
  }

  validateDimensions(width, height, limits);

  for (let index = 0; index < componentCount; index += 1) {
    const offset = 6 + index * 3;
    const componentId = data[offset] ?? 0;
    const sampling = data[offset + 1] ?? 0;
    const horizontalSampling = sampling >>> 4;
    const verticalSampling = sampling & 0x0f;
    const quantizationTable = data[offset + 2] ?? 0xff;

    if (
      state.frameComponentIds.has(componentId) ||
      horizontalSampling === 0 ||
      horizontalSampling > 4 ||
      verticalSampling === 0 ||
      verticalSampling > 4 ||
      quantizationTable > 3
    ) {
      invalid("JPEG frame component 구성이 올바르지 않습니다.");
    }

    state.frameComponentIds.add(componentId);
  }

  state.frameMarker = marker;
  state.seenSof = true;
}

function validateScanHeader(
  data: Uint8Array,
  state: JpegState,
): void {
  if (!state.seenSof || !state.seenDqt || !state.seenDht) {
    invalid("JPEG scan에 필요한 frame·table이 없습니다.");
  }

  const componentCount = data[0] ?? 0;

  if (
    componentCount === 0 ||
    componentCount > 4 ||
    data.byteLength !== 4 + componentCount * 2
  ) {
    invalid("JPEG scan header 길이가 올바르지 않습니다.");
  }

  const scanComponentIds = new Set<number>();

  for (let index = 0; index < componentCount; index += 1) {
    const offset = 1 + index * 2;
    const componentId = data[offset] ?? 0;
    const tables = data[offset + 1] ?? 0xff;

    if (
      !state.frameComponentIds.has(componentId) ||
      scanComponentIds.has(componentId) ||
      (tables >>> 4) > 3 ||
      (tables & 0x0f) > 3
    ) {
      invalid("JPEG scan component 구성이 올바르지 않습니다.");
    }

    scanComponentIds.add(componentId);
  }

  const spectralStart = data[data.byteLength - 3] ?? 0xff;
  const spectralEnd = data[data.byteLength - 2] ?? 0xff;
  const approximation = data[data.byteLength - 1] ?? 0xff;

  if (
    spectralStart > spectralEnd ||
    spectralEnd > 63 ||
    (approximation >>> 4) > 13 ||
    (approximation & 0x0f) > 13
  ) {
    invalid("JPEG scan spectral 구성이 올바르지 않습니다.");
  }

  if (
    state.frameMarker !== 0xc2 &&
    (spectralStart !== 0 ||
      spectralEnd !== 63 ||
      approximation !== 0)
  ) {
    invalid("순차 JPEG scan 파라미터가 올바르지 않습니다.");
  }
}

function validateQuantizationTables(data: Uint8Array): void {
  let offset = 0;

  while (offset < data.byteLength) {
    const tableInfo = data[offset] ?? 0xff;
    const precision = tableInfo >>> 4;
    const tableId = tableInfo & 0x0f;

    if (precision > 1 || tableId > 3) {
      invalid("JPEG quantization table 구성이 올바르지 않습니다.");
    }

    const tableBytes = precision === 0 ? 64 : 128;

    if (offset + 1 + tableBytes > data.byteLength) {
      invalid("JPEG quantization table이 중간에 끝났습니다.");
    }

    for (
      let valueOffset = offset + 1;
      valueOffset < offset + 1 + tableBytes;
      valueOffset += precision === 0 ? 1 : 2
    ) {
      const value =
        precision === 0
          ? (data[valueOffset] ?? 0)
          : toUint16(data.subarray(valueOffset, valueOffset + 2));

      if (value === 0) {
        invalid("JPEG quantization 값이 0입니다.");
      }
    }

    offset += 1 + tableBytes;
  }

  if (offset === 0 || offset !== data.byteLength) {
    invalid("JPEG quantization table 길이가 올바르지 않습니다.");
  }
}

function validateHuffmanTables(data: Uint8Array): void {
  let offset = 0;

  while (offset < data.byteLength) {
    if (offset + 17 > data.byteLength) {
      invalid("JPEG Huffman table이 중간에 끝났습니다.");
    }

    const tableInfo = data[offset] ?? 0xff;
    const tableClass = tableInfo >>> 4;
    const tableId = tableInfo & 0x0f;
    let symbolCount = 0;
    let availableCodes = 1;

    if (tableClass > 1 || tableId > 3) {
      invalid("JPEG Huffman table 구성이 올바르지 않습니다.");
    }

    for (let index = 1; index <= 16; index += 1) {
      const count = data[offset + index] ?? 0;
      symbolCount += count;
      availableCodes = availableCodes * 2 - count;

      if (availableCodes < 0) {
        invalid("JPEG Huffman code 길이 분포가 과할당되었습니다.");
      }
    }

    if (symbolCount === 0 || symbolCount > 256) {
      invalid("JPEG Huffman symbol 수가 올바르지 않습니다.");
    }

    if (offset + 17 + symbolCount > data.byteLength) {
      invalid("JPEG Huffman symbol이 중간에 끝났습니다.");
    }

    for (
      let symbolOffset = offset + 17;
      symbolOffset < offset + 17 + symbolCount;
      symbolOffset += 1
    ) {
      const symbol = data[symbolOffset] ?? 0xff;

      if (
        (tableClass === 0 && symbol > 11) ||
        (tableClass === 1 &&
          ((symbol & 0x0f) > 10 ||
            ((symbol & 0x0f) === 0 &&
              symbol !== 0x00 &&
              symbol !== 0xf0)))
      ) {
        invalid("JPEG Huffman symbol 값이 올바르지 않습니다.");
      }
    }

    offset += 17 + symbolCount;
  }

  if (offset === 0 || offset !== data.byteLength) {
    invalid("JPEG Huffman table 길이가 올바르지 않습니다.");
  }
}

function validateDimensions(
  width: number,
  height: number,
  limits: Required<JpegStructureValidatorOptions>,
): void {
  if (
    width === 0 ||
    height === 0 ||
    width > limits.maxWidth ||
    height > limits.maxHeight ||
    width > Math.floor(limits.maxPixels / height)
  ) {
    invalid("JPEG 이미지 크기 제한을 초과했습니다.");
  }
}

function isSupportedSegmentMarker(marker: number): boolean {
  return (
    SUPPORTED_SOF_MARKERS.has(marker) ||
    marker === DHT ||
    marker === DQT ||
    marker === DNL ||
    marker === DRI ||
    marker === SOS ||
    marker === COM ||
    (marker >= 0xe0 && marker <= 0xef)
  );
}

function retainedSegmentLimit(marker: number): number | null {
  if (isSofMarker(marker)) {
    return 18;
  }

  if (marker === SOS) {
    return 12;
  }

  if (marker === DQT) {
    return 516;
  }

  if (marker === DHT) {
    return 4_096;
  }

  if (marker === DNL || marker === DRI) {
    return 2;
  }

  return null;
}

function isSofMarker(marker: number): boolean {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== DHT &&
    marker !== 0xc8 &&
    marker !== 0xcc
  );
}

function toUint16(bytes: Uint8Array): number {
  if (bytes.byteLength !== 2) {
    invalid("JPEG 16-bit 정수 길이가 올바르지 않습니다.");
  }

  return ((bytes[0] ?? 0) << 8) | (bytes[1] ?? 0);
}

class JpegValidationError extends Error {
  override readonly name = "JpegValidationError";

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
  throw new JpegValidationError("file_structure_invalid", message);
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
