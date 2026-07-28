import { describe, expect, it } from "vitest";

import { TiffStructureValidator } from "../src/index.js";

describe("TiffStructureValidator", () => {
  it("accepts little-endian and big-endian classic TIFF streams", async () => {
    const validator = new TiffStructureValidator();

    await expect(
      validator.validate(fragmented(createTiff("little"), 1)),
    ).resolves.toEqual({
      validator: "tiff-structure-v1",
      verdict: "valid",
    });
    await expect(
      validator.validate(fragmented(createTiff("big"), 3)),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("rejects BigTIFF and unordered IFD tags", async () => {
    const bigTiff = createTiff("little");
    bigTiff[2] = 43;
    const unordered = createTiff("little", {
      unorderedTags: true,
    });

    await expect(
      new TiffStructureValidator().validate(fragmented(bigTiff, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new TiffStructureValidator().validate(fragmented(unordered, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects external value offsets outside or overlapping IFD data", async () => {
    const outside = createTiff("little", {
      bitsPerSampleCount: 3,
      bitsPerSampleOffset: 1_000,
      samplesPerPixel: 3,
    });
    const overlapping = createTiff("little", {
      bitsPerSampleCount: 3,
      bitsPerSampleOffset: 10,
      samplesPerPixel: 3,
    });

    await expect(
      new TiffStructureValidator().validate(fragmented(outside, 11)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new TiffStructureValidator().validate(
        fragmented(overlapping, 11),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects backward IFD chains and missing strip pairs", async () => {
    const cyclic = createTiff("little", { nextIfdOffset: 8 });
    const missingStripCount = createTiff("little", {
      omitStripByteCounts: true,
    });
    const emptyStrip = createTiff("little", {
      stripByteCount: 0,
    });

    await expect(
      new TiffStructureValidator().validate(fragmented(cyclic, 16)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new TiffStructureValidator().validate(
        fragmented(missingStripCount, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new TiffStructureValidator().validate(
        fragmented(emptyStrip, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects pixel, IFD entry and stream limits", async () => {
    const oversized = createTiff("little", {
      height: 11,
      width: 10,
    });

    await expect(
      new TiffStructureValidator({
        maxHeight: 20,
        maxPixels: 100,
        maxWidth: 20,
      }).validate(fragmented(oversized, 16)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new TiffStructureValidator({ maxIfdEntries: 4 }).validate(
        fragmented(createTiff("little"), 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new TiffStructureValidator({ maxStreamBytes: 32 }).validate(
        fragmented(createTiff("little"), 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("propagates object-stream failures for queue retry", async () => {
    const failedStream = (async function* () {
      yield Uint8Array.from([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
      throw new Error("tiff stream interrupted");
    })();

    await expect(
      new TiffStructureValidator().validate(failedStream),
    ).rejects.toThrow("tiff stream interrupted");
  });
});

type ByteOrder = "big" | "little";

interface TiffOptions {
  bitsPerSampleCount?: number;
  bitsPerSampleOffset?: number;
  height?: number;
  nextIfdOffset?: number;
  omitStripByteCounts?: boolean;
  samplesPerPixel?: number;
  stripByteCount?: number;
  unorderedTags?: boolean;
  width?: number;
}

interface Entry {
  count: number;
  tag: number;
  type: number;
  value: number;
}

function createTiff(
  order: ByteOrder,
  options: TiffOptions = {},
): Uint8Array {
  const entries: Entry[] = [
    {
      count: 1,
      tag: 256,
      type: 4,
      value: options.width ?? 1,
    },
    {
      count: 1,
      tag: 257,
      type: 4,
      value: options.height ?? 1,
    },
    {
      count: options.bitsPerSampleCount ?? 1,
      tag: 258,
      type: 3,
      value:
        options.bitsPerSampleCount === 3
          ? (options.bitsPerSampleOffset ?? 128)
          : 8,
    },
    { count: 1, tag: 259, type: 3, value: 1 },
    { count: 1, tag: 262, type: 3, value: 1 },
    { count: 1, tag: 273, type: 4, value: 0 },
    {
      count: 1,
      tag: 277,
      type: 3,
      value: options.samplesPerPixel ?? 1,
    },
    {
      count: 1,
      tag: 278,
      type: 4,
      value: options.height ?? 1,
    },
    ...(options.omitStripByteCounts
      ? []
      : [{
          count: 1,
          tag: 279,
          type: 4,
          value: options.stripByteCount ?? 1,
        }]),
  ];

  if (options.unorderedTags) {
    [entries[0], entries[1]] = [entries[1]!, entries[0]!];
  }

  const ifdLength = 2 + entries.length * 12 + 4;
  const stripOffset = 8 + ifdLength;
  const stripEntry = entries.find((entry) => entry.tag === 273);

  if (stripEntry) {
    stripEntry.value = stripOffset;
  }

  const result = new Uint8Array(stripOffset + 1);
  result[0] = order === "little" ? 0x49 : 0x4d;
  result[1] = result[0];
  writeUint16(result, 2, 42, order);
  writeUint32(result, 4, 8, order);
  writeUint16(result, 8, entries.length, order);

  entries.forEach((entry, index) => {
    const offset = 10 + index * 12;
    writeUint16(result, offset, entry.tag, order);
    writeUint16(result, offset + 2, entry.type, order);
    writeUint32(result, offset + 4, entry.count, order);

    if (entry.type === 3 && entry.count === 1) {
      writeUint16(result, offset + 8, entry.value, order);
    } else {
      writeUint32(result, offset + 8, entry.value, order);
    }
  });
  writeUint32(
    result,
    10 + entries.length * 12,
    options.nextIfdOffset ?? 0,
    order,
  );
  result[stripOffset] = 0;
  return result;
}

function writeUint16(
  target: Uint8Array,
  offset: number,
  value: number,
  order: ByteOrder,
): void {
  if (order === "little") {
    target[offset] = value & 0xff;
    target[offset + 1] = (value >>> 8) & 0xff;
  } else {
    target[offset] = (value >>> 8) & 0xff;
    target[offset + 1] = value & 0xff;
  }
}

function writeUint32(
  target: Uint8Array,
  offset: number,
  value: number,
  order: ByteOrder,
): void {
  if (order === "little") {
    target[offset] = value & 0xff;
    target[offset + 1] = (value >>> 8) & 0xff;
    target[offset + 2] = (value >>> 16) & 0xff;
    target[offset + 3] = (value >>> 24) & 0xff;
  } else {
    target[offset] = (value >>> 24) & 0xff;
    target[offset + 1] = (value >>> 16) & 0xff;
    target[offset + 2] = (value >>> 8) & 0xff;
    target[offset + 3] = value & 0xff;
  }
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
