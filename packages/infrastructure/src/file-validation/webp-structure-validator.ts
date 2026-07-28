import type {
  VaultFormatValidationResult,
  VaultFormatValidator,
} from "@artist-guild/domain";

import { BoundedByteReader } from "./bounded-byte-reader.js";

export interface WebpStructureValidatorOptions {
  maxAnimationDecodedPixels?: number;
  maxAnimationDurationMs?: number;
  maxAnimationFrames?: number;
  maxChunkBytes?: number;
  maxChunks?: number;
  maxHeight?: number;
  maxPixels?: number;
  maxStreamBytes?: number;
  maxWidth?: number;
}

export class WebpStructureValidator implements VaultFormatValidator {
  readonly contentType = "image/webp";
  private readonly limits: Required<WebpStructureValidatorOptions>;

  constructor(options: WebpStructureValidatorOptions = {}) {
    this.limits = {
      maxAnimationDecodedPixels: positiveInteger(
        options.maxAnimationDecodedPixels,
        500_000_000,
        "WebP 애니메이션 누적 픽셀",
      ),
      maxAnimationDurationMs: positiveInteger(
        options.maxAnimationDurationMs,
        5 * 60_000,
        "WebP 애니메이션 누적 시간",
      ),
      maxAnimationFrames: positiveInteger(
        options.maxAnimationFrames,
        500,
        "WebP 애니메이션 최대 프레임 수",
      ),
      maxChunkBytes: positiveInteger(
        options.maxChunkBytes,
        64 * 1024 * 1024,
        "WebP 최대 chunk 크기",
      ),
      maxChunks: positiveInteger(
        options.maxChunks,
        10_000,
        "WebP 최대 chunk 수",
      ),
      maxHeight: positiveInteger(
        options.maxHeight,
        32_768,
        "WebP 최대 높이",
      ),
      maxPixels: positiveInteger(
        options.maxPixels,
        100_000_000,
        "WebP 최대 픽셀 수",
      ),
      maxStreamBytes: positiveInteger(
        options.maxStreamBytes,
        100 * 1024 * 1024,
        "WebP 최대 스트림 크기",
      ),
      maxWidth: positiveInteger(
        options.maxWidth,
        32_768,
        "WebP 최대 너비",
      ),
    };
  }

  async validate(
    source: AsyncIterable<Uint8Array>,
  ): Promise<VaultFormatValidationResult> {
    try {
      await validateWebp(source, this.limits);
      return {
        validator: "webp-structure-v2",
        verdict: "valid",
      };
    } catch (error) {
      if (error instanceof WebpValidationError) {
        return {
          failureCode: error.failureCode,
          validator: "webp-structure-v2",
          verdict: "invalid",
        };
      }

      throw error;
    }
  }
}

interface WebpState {
  animationDecodedPixels: number;
  animationDurationMs: number;
  animationFrameCount: number;
  canvasHeight: number | null;
  canvasWidth: number | null;
  imageAlpha: boolean;
  imageHeight: number | null;
  imageWidth: number | null;
  seenAlpha: boolean;
  seenAnim: boolean;
  seenExif: boolean;
  seenIccp: boolean;
  seenImage: boolean;
  seenTrailingData: boolean;
  seenVp8x: boolean;
  seenXmp: boolean;
  totalChunkCount: number;
  vp8xFlags: number;
}

const RIFF = "RIFF";
const WEBP = "WEBP";
const VP8 = "VP8 ";
const VP8L = "VP8L";
const VP8X = "VP8X";
const ALPH = "ALPH";
const ICCP = "ICCP";
const EXIF = "EXIF";
const XMP = "XMP ";
const ANIM = "ANIM";
const ANMF = "ANMF";
const VP8X_ICC_FLAG = 0x20;
const VP8X_ALPHA_FLAG = 0x10;
const VP8X_EXIF_FLAG = 0x08;
const VP8X_XMP_FLAG = 0x04;
const VP8X_ANIMATION_FLAG = 0x02;

async function validateWebp(
  source: AsyncIterable<Uint8Array>,
  limits: Required<WebpStructureValidatorOptions>,
): Promise<void> {
  const reader = new BoundedByteReader(
    source,
    limits.maxStreamBytes,
    invalid,
  );
  const header = await reader.readExactly(12);

  if (
    fourCc(header.subarray(0, 4)) !== RIFF ||
    fourCc(header.subarray(8, 12)) !== WEBP
  ) {
    invalid("WebP RIFF header가 올바르지 않습니다.");
  }

  const riffSize = toUint32Le(header.subarray(4, 8));
  const expectedTotalBytes = riffSize + 8;

  if (
    riffSize < 4 ||
    riffSize % 2 !== 0 ||
    expectedTotalBytes < 12 ||
    expectedTotalBytes > limits.maxStreamBytes
  ) {
    invalid("WebP RIFF 크기가 올바르지 않습니다.");
  }

  const state: WebpState = {
    animationDecodedPixels: 0,
    animationDurationMs: 0,
    animationFrameCount: 0,
    canvasHeight: null,
    canvasWidth: null,
    imageAlpha: false,
    imageHeight: null,
    imageWidth: null,
    seenAlpha: false,
    seenAnim: false,
    seenExif: false,
    seenIccp: false,
    seenImage: false,
    seenTrailingData: false,
    seenVp8x: false,
    seenXmp: false,
    totalChunkCount: 0,
    vp8xFlags: 0,
  };

  let topLevelChunkCount = 0;

  while (reader.consumedBytes < expectedTotalBytes) {
    if (expectedTotalBytes - reader.consumedBytes < 8) {
      invalid("WebP RIFF 끝에 불완전한 chunk header가 있습니다.");
    }

    topLevelChunkCount += 1;
    countChunk(state, limits);
    const chunkHeader = await reader.readExactly(8);
    const type = fourCc(chunkHeader.subarray(0, 4));
    const chunkSize = toUint32Le(chunkHeader.subarray(4, 8));
    const paddedSize = chunkSize + (chunkSize % 2);

    if (
      chunkSize > limits.maxChunkBytes ||
      paddedSize >
        expectedTotalBytes - reader.consumedBytes
    ) {
      invalid("WebP chunk 크기 또는 RIFF 경계가 올바르지 않습니다.");
    }

    if (type === ANMF) {
      validateAnimationFramePlacement(state);
      await validateAnimationFrame(
        reader,
        chunkSize,
        state,
        limits,
      );

      if (chunkSize % 2 === 1 && (await reader.readByte()) !== 0) {
        invalid("WebP RIFF padding byte가 0이 아닙니다.");
      }

      continue;
    }

    const prefix = await readPayloadPrefix(
      reader,
      chunkSize,
      requiredPrefixLength(type),
    );

    if (chunkSize % 2 === 1 && (await reader.readByte()) !== 0) {
      invalid("WebP RIFF padding byte가 0이 아닙니다.");
    }

    validateChunk(
      type,
      chunkSize,
      prefix,
      state,
      limits,
      topLevelChunkCount,
    );
  }

  validateFinalState(state);

  if (await reader.hasRemaining()) {
    throw new WebpValidationError(
      "polyglot_suspected",
      "WebP RIFF 크기 뒤에 후행 데이터가 있습니다.",
    );
  }
}

function validateChunk(
  type: string,
  chunkSize: number,
  prefix: Uint8Array,
  state: WebpState,
  limits: Required<WebpStructureValidatorOptions>,
  chunkCount: number,
): void {
  if (chunkCount === 1) {
    if (type === VP8X) {
      validateVp8x(prefix, chunkSize, state, limits);
      return;
    }

    if (type === VP8 || type === VP8L) {
      validateImageChunk(type, prefix, chunkSize, state, limits);
      return;
    }

    invalid("WebP 첫 chunk가 VP8, VP8L 또는 VP8X가 아닙니다.");
  }

  if (!state.seenVp8x) {
    invalid("Simple WebP에 추가 chunk가 있습니다.");
  }

  if (state.seenAlpha && !state.seenImage && type !== VP8) {
    invalid("WebP ALPH chunk 바로 뒤에 VP8 chunk가 없습니다.");
  }

  if (type === VP8X) {
    invalid("WebP VP8X chunk가 중복되었습니다.");
  }

  if (type === ICCP) {
    if (
      state.seenIccp ||
      state.seenAnim ||
      state.seenImage ||
      chunkSize === 0
    ) {
      invalid("WebP ICCP chunk 위치나 크기가 올바르지 않습니다.");
    }

    state.seenIccp = true;
    return;
  }

  if (type === ANIM) {
    if (
      !isAnimated(state) ||
      state.seenAnim ||
      state.seenImage ||
      state.seenTrailingData ||
      chunkSize !== 6 ||
      prefix.byteLength !== 6
    ) {
      invalid("WebP ANIM chunk 위치나 크기가 올바르지 않습니다.");
    }

    state.seenAnim = true;
    return;
  }

  if (
    isAnimated(state) &&
    (type === ALPH || type === VP8 || type === VP8L)
  ) {
    invalid("Animated WebP image data는 ANMF 안에 있어야 합니다.");
  }

  if (type === ALPH) {
    if (
      state.seenAlpha ||
      state.seenImage ||
      chunkSize === 0 ||
      !validAlphaHeader(prefix[0] ?? 0xff)
    ) {
      invalid("WebP ALPH chunk 구성이 올바르지 않습니다.");
    }

    state.seenAlpha = true;
    return;
  }

  if (type === VP8 || type === VP8L) {
    validateImageChunk(type, prefix, chunkSize, state, limits);
    return;
  }

  if (type === EXIF) {
    if (
      !state.seenImage ||
      state.seenExif ||
      state.seenXmp ||
      chunkSize === 0
    ) {
      invalid("WebP EXIF chunk 위치나 크기가 올바르지 않습니다.");
    }

    state.seenExif = true;
    state.seenTrailingData = true;
    return;
  }

  if (type === XMP) {
    if (!state.seenImage || state.seenXmp || chunkSize === 0) {
      invalid("WebP XMP chunk 위치나 크기가 올바르지 않습니다.");
    }

    state.seenXmp = true;
    state.seenTrailingData = true;
    return;
  }

  if (!state.seenImage) {
    invalid("알 수 없는 WebP chunk가 image data보다 앞에 있습니다.");
  }

  state.seenTrailingData = true;
}

function validateVp8x(
  data: Uint8Array,
  chunkSize: number,
  state: WebpState,
  limits: Required<WebpStructureValidatorOptions>,
): void {
  if (
    chunkSize !== 10 ||
    data.byteLength !== 10 ||
    ((data[0] ?? 0) & 0xc1) !== 0 ||
    data[1] !== 0 ||
    data[2] !== 0 ||
    data[3] !== 0
  ) {
    invalid("WebP VP8X reserved field가 올바르지 않습니다.");
  }

  const flags = data[0] ?? 0;

  const width = toUint24Le(data.subarray(4, 7)) + 1;
  const height = toUint24Le(data.subarray(7, 10)) + 1;
  validateDimensions(width, height, limits);
  state.canvasWidth = width;
  state.canvasHeight = height;
  state.seenVp8x = true;
  state.vp8xFlags = flags;
}

function validateImageChunk(
  type: string,
  data: Uint8Array,
  chunkSize: number,
  state: WebpState,
  limits: Required<WebpStructureValidatorOptions>,
): void {
  if (state.seenImage) {
    invalid("WebP image data chunk가 중복되었습니다.");
  }

  const image = validateBitstreamChunk(
    type,
    data,
    chunkSize,
    state.seenAlpha,
    limits,
  );
  state.imageWidth = image.width;
  state.imageHeight = image.height;
  state.imageAlpha = image.alpha;
  state.seenImage = true;
}

interface WebpBitstream {
  alpha: boolean;
  height: number;
  width: number;
}

function validateBitstreamChunk(
  type: string,
  data: Uint8Array,
  chunkSize: number,
  seenAlpha: boolean,
  limits: Required<WebpStructureValidatorOptions>,
): WebpBitstream {
  if (type === VP8) {
    if (
      chunkSize < 10 ||
      data.byteLength < 10 ||
      ((data[0] ?? 1) & 1) !== 0 ||
      data[3] !== 0x9d ||
      data[4] !== 0x01 ||
      data[5] !== 0x2a
    ) {
      invalid("WebP VP8 key frame header가 올바르지 않습니다.");
    }

    const width =
      ((data[6] ?? 0) | ((data[7] ?? 0) << 8)) & 0x3fff;
    const height =
      ((data[8] ?? 0) | ((data[9] ?? 0) << 8)) & 0x3fff;
    validateDimensions(width, height, limits);
    return {
      alpha: seenAlpha,
      height,
      width,
    };
  }

  if (
    type !== VP8L ||
    seenAlpha ||
    chunkSize < 5 ||
    data.byteLength < 5 ||
    data[0] !== 0x2f
  ) {
    invalid("WebP VP8L header 또는 ALPH 조합이 올바르지 않습니다.");
  }

  const bits = toUint32Le(data.subarray(1, 5));
  const width = (bits & 0x3fff) + 1;
  const height = ((bits >>> 14) & 0x3fff) + 1;
  const alpha = ((bits >>> 28) & 1) === 1;
  const version = bits >>> 29;

  if (version !== 0) {
    invalid("WebP VP8L version이 올바르지 않습니다.");
  }

  validateDimensions(width, height, limits);
  return {
    alpha,
    height,
    width,
  };
}

function validateAnimationFramePlacement(state: WebpState): void {
  if (
    !state.seenVp8x ||
    !isAnimated(state) ||
    !state.seenAnim ||
    state.seenTrailingData
  ) {
    invalid("WebP ANMF chunk 위치가 올바르지 않습니다.");
  }
}

async function validateAnimationFrame(
  reader: BoundedByteReader,
  chunkSize: number,
  state: WebpState,
  limits: Required<WebpStructureValidatorOptions>,
): Promise<void> {
  if (chunkSize < 16) {
    invalid("WebP ANMF frame header가 불완전합니다.");
  }

  const header = await reader.readExactly(16);
  const frameX = toUint24Le(header.subarray(0, 3)) * 2;
  const frameY = toUint24Le(header.subarray(3, 6)) * 2;
  const frameWidth = toUint24Le(header.subarray(6, 9)) + 1;
  const frameHeight = toUint24Le(header.subarray(9, 12)) + 1;
  const frameDuration = toUint24Le(header.subarray(12, 15));
  const frameFlags = header[15] ?? 0xff;

  if ((frameFlags & 0xfc) !== 0) {
    invalid("WebP ANMF reserved flag가 올바르지 않습니다.");
  }

  validateDimensions(frameWidth, frameHeight, limits);

  if (
    state.canvasWidth === null ||
    state.canvasHeight === null ||
    frameX + frameWidth > state.canvasWidth ||
    frameY + frameHeight > state.canvasHeight
  ) {
    invalid("WebP animation frame이 canvas 경계를 벗어났습니다.");
  }

  if (state.animationFrameCount >= limits.maxAnimationFrames) {
    invalid("WebP 애니메이션 프레임 수 제한을 초과했습니다.");
  }

  if (
    frameDuration >
    limits.maxAnimationDurationMs - state.animationDurationMs
  ) {
    invalid("WebP 애니메이션 누적 시간 제한을 초과했습니다.");
  }

  if (
    frameWidth >
    Math.floor(
      (limits.maxAnimationDecodedPixels -
        state.animationDecodedPixels) /
        frameHeight,
    )
  ) {
    invalid("WebP 애니메이션 누적 픽셀 제한을 초과했습니다.");
  }

  const frameAlpha = await validateAnimationFrameData(
    reader,
    chunkSize - 16,
    frameWidth,
    frameHeight,
    state,
    limits,
  );
  state.animationDecodedPixels += frameWidth * frameHeight;
  state.animationDurationMs += frameDuration;
  state.animationFrameCount += 1;
  state.imageAlpha ||= frameAlpha;
  state.seenImage = true;
}

async function validateAnimationFrameData(
  reader: BoundedByteReader,
  frameDataBytes: number,
  frameWidth: number,
  frameHeight: number,
  state: WebpState,
  limits: Required<WebpStructureValidatorOptions>,
): Promise<boolean> {
  let remaining = frameDataBytes;
  let seenAlpha = false;
  let seenBitstream = false;
  let seenUnknown = false;
  let frameAlpha = false;

  while (remaining > 0) {
    if (remaining < 8) {
      invalid("WebP ANMF subchunk header가 불완전합니다.");
    }

    countChunk(state, limits);
    const header = await reader.readExactly(8);
    remaining -= 8;
    const type = fourCc(header.subarray(0, 4));
    const chunkSize = toUint32Le(header.subarray(4, 8));
    const paddedSize = chunkSize + (chunkSize % 2);

    if (
      chunkSize > limits.maxChunkBytes ||
      paddedSize > remaining
    ) {
      invalid("WebP ANMF subchunk 크기가 올바르지 않습니다.");
    }

    const prefix = await readPayloadPrefix(
      reader,
      chunkSize,
      requiredPrefixLength(type),
    );

    if (chunkSize % 2 === 1 && (await reader.readByte()) !== 0) {
      invalid("WebP ANMF subchunk padding byte가 0이 아닙니다.");
    }

    remaining -= paddedSize;

    if (type === ALPH) {
      if (
        seenAlpha ||
        seenBitstream ||
        seenUnknown ||
        chunkSize === 0 ||
        !validAnimationAlphaChunk(
          prefix[0] ?? 0xff,
          chunkSize,
          frameWidth,
          frameHeight,
        )
      ) {
        invalid("WebP ANMF ALPH subchunk 구성이 올바르지 않습니다.");
      }

      seenAlpha = true;
      continue;
    }

    if (type === VP8 || type === VP8L) {
      if (seenBitstream || seenUnknown) {
        invalid("WebP ANMF bitstream subchunk가 중복되었습니다.");
      }

      const image = validateBitstreamChunk(
        type,
        prefix,
        chunkSize,
        seenAlpha,
        limits,
      );

      if (
        image.width !== frameWidth ||
        image.height !== frameHeight
      ) {
        invalid("WebP ANMF 크기와 bitstream 크기가 다릅니다.");
      }

      frameAlpha = image.alpha;
      seenBitstream = true;
      continue;
    }

    if (isKnownWebpChunk(type) || !seenBitstream) {
      invalid("WebP ANMF 내부 chunk 순서가 올바르지 않습니다.");
    }

    seenUnknown = true;
  }

  if (!seenBitstream) {
    invalid("WebP ANMF에 bitstream subchunk가 없습니다.");
  }

  return frameAlpha;
}

function validateFinalState(state: WebpState): void {
  if (!state.seenImage) {
    invalid("WebP image data가 없습니다.");
  }

  if (!state.seenVp8x) {
    return;
  }

  if (isAnimated(state)) {
    if (
      !state.seenAnim ||
      state.animationFrameCount === 0 ||
      flagSet(state.vp8xFlags, VP8X_ICC_FLAG) !== state.seenIccp ||
      flagSet(state.vp8xFlags, VP8X_ALPHA_FLAG) !==
        state.imageAlpha ||
      flagSet(state.vp8xFlags, VP8X_EXIF_FLAG) !== state.seenExif ||
      flagSet(state.vp8xFlags, VP8X_XMP_FLAG) !== state.seenXmp
    ) {
      invalid(
        "Animated WebP feature flag 또는 frame 구성이 실제 chunk와 다릅니다.",
      );
    }

    return;
  }

  if (
    state.seenAnim ||
    state.canvasWidth !== state.imageWidth ||
    state.canvasHeight !== state.imageHeight ||
    flagSet(state.vp8xFlags, VP8X_ICC_FLAG) !== state.seenIccp ||
    flagSet(state.vp8xFlags, VP8X_ALPHA_FLAG) !== state.imageAlpha ||
    flagSet(state.vp8xFlags, VP8X_EXIF_FLAG) !== state.seenExif ||
    flagSet(state.vp8xFlags, VP8X_XMP_FLAG) !== state.seenXmp
  ) {
    invalid("WebP VP8X feature flag 또는 canvas가 실제 chunk와 다릅니다.");
  }
}

async function readPayloadPrefix(
  reader: BoundedByteReader,
  chunkSize: number,
  prefixLength: number,
): Promise<Uint8Array> {
  const retainedLength = Math.min(chunkSize, prefixLength);
  const prefix =
    retainedLength > 0
      ? await reader.readExactly(retainedLength)
      : new Uint8Array();
  let remaining = chunkSize - retainedLength;

  while (remaining > 0) {
    const bytes = await reader.readSome(
      Math.min(remaining, 64 * 1024),
    );

    if (!bytes) {
      invalid("WebP chunk payload가 중간에 끝났습니다.");
    }

    remaining -= bytes.byteLength;
  }

  return prefix;
}

function requiredPrefixLength(type: string): number {
  if (type === VP8 || type === VP8X) {
    return 10;
  }

  if (type === VP8L) {
    return 5;
  }

  if (type === ALPH) {
    return 1;
  }

  if (type === ANIM) {
    return 6;
  }

  return 0;
}

function countChunk(
  state: WebpState,
  limits: Required<WebpStructureValidatorOptions>,
): void {
  state.totalChunkCount += 1;

  if (state.totalChunkCount > limits.maxChunks) {
    invalid("WebP chunk 수 제한을 초과했습니다.");
  }
}

function isAnimated(state: WebpState): boolean {
  return flagSet(state.vp8xFlags, VP8X_ANIMATION_FLAG);
}

function isKnownWebpChunk(type: string): boolean {
  return (
    type === VP8 ||
    type === VP8L ||
    type === VP8X ||
    type === ALPH ||
    type === ICCP ||
    type === EXIF ||
    type === XMP ||
    type === ANIM ||
    type === ANMF
  );
}

function validAlphaHeader(value: number): boolean {
  const reserved = value >>> 6;
  const preprocessing = (value >>> 4) & 0x03;
  const compression = value & 0x03;
  return reserved === 0 && preprocessing <= 1 && compression <= 1;
}

function validAnimationAlphaChunk(
  header: number,
  chunkSize: number,
  width: number,
  height: number,
): boolean {
  if (!validAlphaHeader(header)) {
    return false;
  }

  const compression = header & 0x03;
  return compression !== 0 || chunkSize === 1 + width * height;
}

function validateDimensions(
  width: number,
  height: number,
  limits: Required<WebpStructureValidatorOptions>,
): void {
  if (
    width === 0 ||
    height === 0 ||
    width > limits.maxWidth ||
    height > limits.maxHeight ||
    width > Math.floor(limits.maxPixels / height)
  ) {
    invalid("WebP 이미지 크기 제한을 초과했습니다.");
  }
}

function fourCc(bytes: Uint8Array): string {
  if (
    bytes.byteLength !== 4 ||
    ![...bytes].every((value) => value >= 0x20 && value <= 0x7e)
  ) {
    invalid("WebP FourCC가 올바르지 않습니다.");
  }

  return String.fromCharCode(
    bytes[0] ?? 0,
    bytes[1] ?? 0,
    bytes[2] ?? 0,
    bytes[3] ?? 0,
  );
}

function toUint24Le(bytes: Uint8Array): number {
  if (bytes.byteLength !== 3) {
    invalid("WebP uint24 길이가 올바르지 않습니다.");
  }

  return (
    (bytes[0] ?? 0) |
    ((bytes[1] ?? 0) << 8) |
    ((bytes[2] ?? 0) << 16)
  );
}

function toUint32Le(bytes: Uint8Array): number {
  if (bytes.byteLength !== 4) {
    invalid("WebP uint32 길이가 올바르지 않습니다.");
  }

  return (
    ((bytes[0] ?? 0) |
      ((bytes[1] ?? 0) << 8) |
      ((bytes[2] ?? 0) << 16) |
      ((bytes[3] ?? 0) << 24)) >>>
    0
  );
}

function flagSet(flags: number, mask: number): boolean {
  return (flags & mask) !== 0;
}

class WebpValidationError extends Error {
  override readonly name = "WebpValidationError";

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
  throw new WebpValidationError("file_structure_invalid", message);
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
