import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";

import { PsdStructureValidator } from "../src/index.js";

describe("PsdStructureValidator", () => {
  it("accepts raw, RLE and bounded ZIP composite image data", async () => {
    const validator = new PsdStructureValidator();

    await expect(
      validator.validate(fragmented(createPsd({ compression: 0 }), 1)),
    ).resolves.toEqual({
      validator: "psd-structure-v1",
      verdict: "valid",
    });
    await expect(
      validator.validate(fragmented(createPsd({ compression: 1 }), 3)),
    ).resolves.toMatchObject({ verdict: "valid" });
    await expect(
      validator.validate(fragmented(createPsd({ compression: 2 }), 5)),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("classifies bytes after raw or RLE image data as a polyglot risk", async () => {
    const raw = concat(
      createPsd({ compression: 0 }),
      new TextEncoder().encode("%PDF"),
    );
    const rle = concat(
      createPsd({ compression: 1 }),
      new TextEncoder().encode("<svg"),
    );

    await expect(
      new PsdStructureValidator().validate(fragmented(raw, 8)),
    ).resolves.toEqual({
      failureCode: "polyglot_suspected",
      validator: "psd-structure-v1",
      verdict: "invalid",
    });
    await expect(
      new PsdStructureValidator().validate(fragmented(rle, 8)),
    ).resolves.toMatchObject({
      failureCode: "polyglot_suspected",
      verdict: "invalid",
    });
  });

  it("validates indexed color data and image resource blocks", async () => {
    const indexed = createPsd({
      channels: 1,
      colorMode: 2,
      colorModeData: new Uint8Array(768),
      depth: 8,
      resources: resourceBlock(),
    });

    await expect(
      new PsdStructureValidator().validate(fragmented(indexed, 17)),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("rejects invalid header and color mode section combinations", async () => {
    const invalidReserved = createPsd();
    invalidReserved[6] = 1;
    const invalidIndexed = createPsd({
      channels: 1,
      colorMode: 2,
      colorModeData: new Uint8Array(16),
      depth: 8,
    });

    await expect(
      new PsdStructureValidator().validate(
        fragmented(invalidReserved, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PsdStructureValidator().validate(
        fragmented(invalidIndexed, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects resource and layer section boundary violations", async () => {
    const badResource = resourceBlock();
    badResource[0] = 0;
    const invalidResource = createPsd({ resources: badResource });
    const invalidLayer = createPsd({
      layerMaskData: concat(
        uint32(100),
        uint32(0),
      ),
    });

    await expect(
      new PsdStructureValidator().validate(
        fragmented(invalidResource, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PsdStructureValidator().validate(
        fragmented(invalidLayer, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("accepts bounded additional layer information", async () => {
    const taggedData = concat(
      new TextEncoder().encode("8BIMluni"),
      uint32(1),
      Uint8Array.from([1, 0, 0, 0]),
    );
    const layerMaskData = concat(uint32(0), uint32(0), taggedData);

    await expect(
      new PsdStructureValidator().validate(
        fragmented(createPsd({ layerMaskData }), 7),
      ),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("rejects decoded, RLE row and stream limits", async () => {
    const psd = createPsd({
      channels: 3,
      compression: 1,
      height: 2,
      width: 2,
    });

    await expect(
      new PsdStructureValidator({ maxDecodedBytes: 4 }).validate(
        fragmented(psd, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PsdStructureValidator({ maxRleRows: 2 }).validate(
        fragmented(psd, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PsdStructureValidator({ maxStreamBytes: 32 }).validate(
        fragmented(psd, 16),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("propagates object-stream failures for queue retry", async () => {
    const failedStream = (async function* () {
      yield new TextEncoder().encode("8BPS");
      throw new Error("psd stream interrupted");
    })();

    await expect(
      new PsdStructureValidator().validate(failedStream),
    ).rejects.toThrow("psd stream interrupted");
  });
});

interface PsdOptions {
  channels?: number;
  colorMode?: number;
  colorModeData?: Uint8Array;
  compression?: 0 | 1 | 2 | 3;
  depth?: number;
  height?: number;
  layerMaskData?: Uint8Array;
  resources?: Uint8Array;
  width?: number;
}

function createPsd(options: PsdOptions = {}): Uint8Array {
  const channels = options.channels ?? 3;
  const height = options.height ?? 1;
  const width = options.width ?? 1;
  const depth = options.depth ?? 8;
  const compression = options.compression ?? 0;
  const header = new Uint8Array(26);
  header.set(new TextEncoder().encode("8BPS"), 0);
  writeUint16(header, 4, 1);
  writeUint16(header, 12, channels);
  writeUint32(header, 14, height);
  writeUint32(header, 18, width);
  writeUint16(header, 22, depth);
  writeUint16(header, 24, options.colorMode ?? 3);
  const colorModeData = options.colorModeData ?? new Uint8Array();
  const resources = options.resources ?? new Uint8Array();
  const layerMaskData = options.layerMaskData ?? new Uint8Array();
  const decodedBytes =
    Math.ceil((width * depth) / 8) * height * channels;
  let imageData: Uint8Array;

  if (compression === 0) {
    imageData = new Uint8Array(decodedBytes);
  } else if (compression === 1) {
    const rowCount = channels * height;
    const rowTable = new Uint8Array(rowCount * 2);

    for (let row = 0; row < rowCount; row += 1) {
      writeUint16(rowTable, row * 2, 2);
    }

    imageData = concat(
      rowTable,
      ...Array.from(
        { length: rowCount },
        () => Uint8Array.from([0, 0]),
      ),
    );
  } else {
    imageData = Uint8Array.from(
      deflateSync(new Uint8Array(decodedBytes)),
    );
  }

  return concat(
    header,
    uint32(colorModeData.byteLength),
    colorModeData,
    uint32(resources.byteLength),
    resources,
    uint32(layerMaskData.byteLength),
    layerMaskData,
    uint16(compression),
    imageData,
  );
}

function resourceBlock(): Uint8Array {
  return concat(
    new TextEncoder().encode("8BIM"),
    uint16(1_000),
    Uint8Array.from([0, 0]),
    uint32(3),
    Uint8Array.from([1, 2, 3, 0]),
  );
}

function uint16(value: number): Uint8Array {
  const result = new Uint8Array(2);
  writeUint16(result, 0, value);
  return result;
}

function uint32(value: number): Uint8Array {
  const result = new Uint8Array(4);
  writeUint32(result, 0, value);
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
