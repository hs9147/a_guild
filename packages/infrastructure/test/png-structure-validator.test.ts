import { describe, expect, it } from "vitest";

import { PngStructureValidator } from "../src/index.js";

describe("PngStructureValidator", () => {
  it("accepts a bounded PNG stream split across byte boundaries", async () => {
    const validator = new PngStructureValidator();
    const png = createPng([
      chunk("IHDR", ihdr(1, 1)),
      chunk("IDAT", Uint8Array.from([0x78, 0x9c])),
      chunk("IEND"),
    ]);

    await expect(validator.validate(fragmented(png, 1))).resolves.toEqual({
      validator: "png-structure-v1",
      verdict: "valid",
    });
  });

  it("classifies bytes after IEND as a polyglot risk", async () => {
    const validator = new PngStructureValidator();
    const png = concat(
      createPng([
        chunk("IHDR", ihdr(1, 1)),
        chunk("IDAT", Uint8Array.from([0x00])),
        chunk("IEND"),
      ]),
      new TextEncoder().encode("%PDF-1.7"),
    );

    await expect(validator.validate(fragmented(png, 7))).resolves.toEqual({
      failureCode: "polyglot_suspected",
      validator: "png-structure-v1",
      verdict: "invalid",
    });
  });

  it("rejects a chunk with an invalid CRC", async () => {
    const validator = new PngStructureValidator();
    const png = createPng([
      chunk("IHDR", ihdr(1, 1)),
      chunk("IDAT", Uint8Array.from([0x00])),
      chunk("IEND"),
    ]);
    png[png.byteLength - 1] ^= 0xff;

    await expect(validator.validate(fragmented(png, 64))).resolves.toEqual({
      failureCode: "file_structure_invalid",
      validator: "png-structure-v1",
      verdict: "invalid",
    });
  });

  it("rejects image dimensions above the configured pixel bound", async () => {
    const validator = new PngStructureValidator({
      maxHeight: 100,
      maxPixels: 100,
      maxWidth: 100,
    });
    const png = createPng([
      chunk("IHDR", ihdr(11, 10)),
      chunk("IDAT", Uint8Array.from([0x00])),
      chunk("IEND"),
    ]);

    await expect(validator.validate(fragmented(png, 9))).resolves.toEqual({
      failureCode: "file_structure_invalid",
      validator: "png-structure-v1",
      verdict: "invalid",
    });
  });

  it("rejects non-contiguous IDAT chunks", async () => {
    const validator = new PngStructureValidator();
    const png = createPng([
      chunk("IHDR", ihdr(1, 1)),
      chunk("IDAT", Uint8Array.from([0x00])),
      chunk("tEXt", new TextEncoder().encode("key\0value")),
      chunk("IDAT", Uint8Array.from([0x01])),
      chunk("IEND"),
    ]);

    await expect(validator.validate(fragmented(png, 5))).resolves.toEqual({
      failureCode: "file_structure_invalid",
      validator: "png-structure-v1",
      verdict: "invalid",
    });
  });

  it("rejects unknown critical chunks and excessive chunk counts", async () => {
    const unknownCritical = createPng([
      chunk("IHDR", ihdr(1, 1)),
      chunk("ABCD"),
      chunk("IDAT", Uint8Array.from([0x00])),
      chunk("IEND"),
    ]);
    const tooManyChunks = createPng([
      chunk("IHDR", ihdr(1, 1)),
      chunk("IDAT", Uint8Array.from([0x00])),
      chunk("IEND"),
    ]);

    await expect(
      new PngStructureValidator().validate(
        fragmented(unknownCritical, 32),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PngStructureValidator({ maxChunks: 2 }).validate(
        fragmented(tooManyChunks, 32),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects chunk and stream byte limits before unbounded buffering", async () => {
    const png = createPng([
      chunk("IHDR", ihdr(1, 1)),
      chunk("IDAT", Uint8Array.from([0x00, 0x01, 0x02])),
      chunk("IEND"),
    ]);

    await expect(
      new PngStructureValidator({ maxChunkBytes: 2 }).validate(
        fragmented(png, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PngStructureValidator({ maxStreamBytes: 16 }).validate(
        fragmented(png, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("propagates object-stream failures for queue retry", async () => {
    const validator = new PngStructureValidator();
    const failedStream = (async function* () {
      yield PNG_SIGNATURE;
      throw new Error("object stream interrupted");
    })();

    await expect(validator.validate(failedStream)).rejects.toThrow(
      "object stream interrupted",
    );
  });
});

const PNG_SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function createPng(chunks: readonly Uint8Array[]): Uint8Array {
  return concat(PNG_SIGNATURE, ...chunks);
}

function ihdr(width: number, height: number): Uint8Array {
  const data = new Uint8Array(13);
  writeUint32(data, 0, width);
  writeUint32(data, 4, height);
  data[8] = 8;
  data[9] = 6;
  return data;
}

function chunk(
  type: string,
  data: Uint8Array = new Uint8Array(),
): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const result = new Uint8Array(12 + data.byteLength);
  writeUint32(result, 0, data.byteLength);
  result.set(typeBytes, 4);
  result.set(data, 8);
  writeUint32(
    result,
    8 + data.byteLength,
    crc32(concat(typeBytes, data)),
  );
  return result;
}

function writeUint32(
  target: Uint8Array,
  offset: number,
  value: number,
): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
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

function crc32(bytes: Uint8Array): number {
  let crc = 0xffff_ffff;

  for (const byte of bytes) {
    crc ^= byte;

    for (let bit = 0; bit < 8; bit += 1) {
      crc =
        (crc & 1) !== 0
          ? (0xedb8_8320 ^ (crc >>> 1)) >>> 0
          : crc >>> 1;
    }
  }

  return (crc ^ 0xffff_ffff) >>> 0;
}
