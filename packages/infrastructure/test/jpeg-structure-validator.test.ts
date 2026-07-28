import { describe, expect, it } from "vitest";

import { JpegStructureValidator } from "../src/index.js";

describe("JpegStructureValidator", () => {
  it("accepts a bounded baseline JPEG split across byte boundaries", async () => {
    const validator = new JpegStructureValidator();
    const jpeg = createJpeg();

    await expect(validator.validate(fragmented(jpeg, 1))).resolves.toEqual({
      validator: "jpeg-structure-v1",
      verdict: "valid",
    });
  });

  it("classifies bytes after EOI as a polyglot risk", async () => {
    const validator = new JpegStructureValidator();
    const jpeg = concat(
      createJpeg(),
      new TextEncoder().encode("<html>"),
    );

    await expect(validator.validate(fragmented(jpeg, 7))).resolves.toEqual({
      failureCode: "polyglot_suspected",
      validator: "jpeg-structure-v1",
      verdict: "invalid",
    });
  });

  it("rejects zero quantization values and empty entropy data", async () => {
    const zeroTable = new Uint8Array(65);
    const invalidQuantization = createJpeg({
      quantizationTable: zeroTable,
    });
    const emptyEntropy = createJpeg({
      entropyData: new Uint8Array(),
    });
    const overSubscribedTable = new Uint8Array(20);
    overSubscribedTable[1] = 3;
    const invalidHuffman = createJpeg({
      huffmanTable: overSubscribedTable,
    });

    await expect(
      new JpegStructureValidator().validate(
        fragmented(invalidQuantization, 13),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new JpegStructureValidator().validate(
        fragmented(invalidHuffman, 13),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new JpegStructureValidator().validate(
        fragmented(emptyEntropy, 13),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects dimensions and marker counts above configured bounds", async () => {
    const oversized = createJpeg({ height: 11, width: 10 });

    await expect(
      new JpegStructureValidator({
        maxHeight: 20,
        maxPixels: 100,
        maxWidth: 20,
      }).validate(fragmented(oversized, 32)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new JpegStructureValidator({ maxMarkers: 4 }).validate(
        fragmented(createJpeg(), 32),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("accepts stuffed bytes and restart markers inside entropy data", async () => {
    const jpeg = createJpeg({
      entropyData: Uint8Array.from([
        0x10,
        0xff,
        0x00,
        0x20,
        0xff,
        0xd0,
        0x30,
      ]),
    });

    await expect(
      new JpegStructureValidator().validate(fragmented(jpeg, 2)),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("rejects segment and stream size limits", async () => {
    const jpeg = createJpeg();

    await expect(
      new JpegStructureValidator({ maxSegmentBytes: 32 }).validate(
        fragmented(jpeg, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new JpegStructureValidator({ maxStreamBytes: 32 }).validate(
        fragmented(jpeg, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("propagates object-stream failures for queue retry", async () => {
    const failedStream = (async function* () {
      yield Uint8Array.from([0xff, 0xd8]);
      throw new Error("jpeg stream interrupted");
    })();

    await expect(
      new JpegStructureValidator().validate(failedStream),
    ).rejects.toThrow("jpeg stream interrupted");
  });
});

interface CreateJpegOptions {
  entropyData?: Uint8Array;
  height?: number;
  huffmanTable?: Uint8Array;
  quantizationTable?: Uint8Array;
  width?: number;
}

function createJpeg(options: CreateJpegOptions = {}): Uint8Array {
  const quantizationTable =
    options.quantizationTable ?? validQuantizationTable();
  const frame = new Uint8Array(9);
  frame[0] = 8;
  writeUint16(frame, 1, options.height ?? 1);
  writeUint16(frame, 3, options.width ?? 1);
  frame[5] = 1;
  frame[6] = 1;
  frame[7] = 0x11;
  frame[8] = 0;

  return concat(
    Uint8Array.from([0xff, 0xd8]),
    segment(0xdb, quantizationTable),
    segment(0xc0, frame),
    segment(0xc4, options.huffmanTable ?? huffmanTables()),
    segment(
      0xda,
      Uint8Array.from([1, 1, 0, 0, 63, 0]),
    ),
    options.entropyData ?? Uint8Array.from([0x10]),
    Uint8Array.from([0xff, 0xd9]),
  );
}

function validQuantizationTable(): Uint8Array {
  const table = new Uint8Array(65);
  table.fill(1, 1);
  return table;
}

function huffmanTables(): Uint8Array {
  const dc = new Uint8Array(18);
  dc[1] = 1;
  dc[17] = 0;
  const ac = new Uint8Array(18);
  ac[0] = 0x10;
  ac[1] = 1;
  ac[17] = 0;
  return concat(dc, ac);
}

function segment(marker: number, data: Uint8Array): Uint8Array {
  const result = new Uint8Array(4 + data.byteLength);
  result[0] = 0xff;
  result[1] = marker;
  writeUint16(result, 2, data.byteLength + 2);
  result.set(data, 4);
  return result;
}

function writeUint16(
  target: Uint8Array,
  offset: number,
  value: number,
): void {
  target[offset] = (value >>> 8) & 0xff;
  target[offset + 1] = value & 0xff;
}

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.byteLength, 0),
  );
  let offset = 0;

  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }

  return result;
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
