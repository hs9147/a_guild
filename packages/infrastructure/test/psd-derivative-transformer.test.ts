import { deflateSync } from "node:zlib";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { PsdDerivativeTransformer } from "../src/index.js";

describe("PsdDerivativeTransformer", () => {
  it.each([0, 1, 2, 3])(
    "renders an 8-bit RGB composite compressed with mode %i",
    async (compression) => {
      const pixels = 4;
      const source = createPsd({
        channels: 3,
        compression,
        height: 2,
        planes: Buffer.concat([
          Buffer.alloc(pixels, 220),
          Buffer.alloc(pixels, 30),
          Buffer.alloc(pixels, 10),
        ]),
        width: 2,
      });
      const transformer = new PsdDerivativeTransformer();
      const result = await transformer.transform(
        "image/vnd.adobe.photoshop",
        fragmented(source, 3),
      );

      expect(result).not.toBeNull();

      if (!result) {
        return;
      }

      expect(result).toMatchObject({
        contentType: "image/webp",
        height: 2,
        processor: "psd-composite-webp-v1",
        width: 2,
      });
      const { data, info } = await sharp(result.body)
        .raw()
        .toBuffer({ resolveWithObject: true });

      expect(info).toMatchObject({
        channels: 3,
        height: 2,
        width: 2,
      });
      expect(data[0]).toBeGreaterThan(180);
      expect(data[1]).toBeLessThan(70);
      expect(data[2]).toBeLessThan(50);
      await expectMetadataStripped(result.body);
    },
  );

  it("renders indexed palette colors and grayscale alpha", async () => {
    const palette = Buffer.alloc(768);
    palette[5] = 20;
    palette[256 + 5] = 180;
    palette[512 + 5] = 80;
    const transformer = new PsdDerivativeTransformer();
    const indexed = await transformer.transform(
      "image/vnd.adobe.photoshop",
      singleChunk(
        createPsd({
          channels: 1,
          colorMode: 2,
          colorModeData: palette,
          height: 1,
          planes: Buffer.from([5]),
          width: 1,
        }),
      ),
    );
    const grayscale = await transformer.transform(
      "image/vnd.adobe.photoshop",
      singleChunk(
        createPsd({
          channels: 2,
          colorMode: 1,
          height: 1,
          planes: Buffer.from([120, 64]),
          width: 1,
        }),
      ),
    );

    expect(indexed).not.toBeNull();
    expect(grayscale).not.toBeNull();

    if (!indexed || !grayscale) {
      return;
    }

    const indexedPixel = await sharp(indexed.body).raw().toBuffer();
    const grayscalePixel = await sharp(grayscale.body)
      .ensureAlpha()
      .raw()
      .toBuffer();

    expect(indexedPixel[0]).toBeLessThan(60);
    expect(indexedPixel[1]).toBeGreaterThan(140);
    expect(indexedPixel[2]).toBeGreaterThan(45);
    expect(grayscalePixel[0]).toBeCloseTo(120, -1);
    expect(grayscalePixel[1]).toBeCloseTo(120, -1);
    expect(grayscalePixel[2]).toBeCloseTo(120, -1);
    expect(grayscalePixel[3]).toBeCloseTo(64, -1);
  });

  it("returns no derivative for valid composites outside the renderer policy", async () => {
    const cmyk = createPsd({
      channels: 4,
      colorMode: 4,
      height: 1,
      planes: Buffer.alloc(4),
      width: 1,
    });
    const tooManyPixels = createPsd({
      channels: 3,
      height: 1,
      planes: Buffer.alloc(6),
      width: 2,
    });

    await expect(
      new PsdDerivativeTransformer().transform(
        "image/vnd.adobe.photoshop",
        singleChunk(cmyk),
      ),
    ).resolves.toBeNull();
    await expect(
      new PsdDerivativeTransformer({
        maxSourcePixels: 1,
      }).transform(
        "image/vnd.adobe.photoshop",
        singleChunk(tooManyPixels),
      ),
    ).resolves.toBeNull();
  });

  it("rejects structurally invalid PSD input", async () => {
    await expect(
      new PsdDerivativeTransformer().transform(
        "image/vnd.adobe/photoshop",
        singleChunk(Buffer.from("not-a-psd")),
      ),
    ).rejects.toThrow("Content-Type");
    await expect(
      new PsdDerivativeTransformer().transform(
        "image/vnd.adobe.photoshop",
        singleChunk(Buffer.from("not-a-psd")),
      ),
    ).rejects.toThrow("구조");
  });
});

interface PsdOptions {
  channels?: number;
  colorMode?: number;
  colorModeData?: Buffer;
  compression?: number;
  depth?: number;
  height: number;
  planes: Buffer;
  width: number;
}

function createPsd(options: PsdOptions): Buffer {
  const channels = options.channels ?? 3;
  const colorMode = options.colorMode ?? 3;
  const colorModeData = options.colorModeData ?? Buffer.alloc(0);
  const compression = options.compression ?? 0;
  const depth = options.depth ?? 8;
  const header = Buffer.alloc(26);

  header.write("8BPS", 0, "ascii");
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(channels, 12);
  header.writeUInt32BE(options.height, 14);
  header.writeUInt32BE(options.width, 18);
  header.writeUInt16BE(depth, 22);
  header.writeUInt16BE(colorMode, 24);

  const colorModeLength = Buffer.alloc(4);
  colorModeLength.writeUInt32BE(colorModeData.byteLength);
  const emptySection = Buffer.alloc(4);
  const compressionField = Buffer.alloc(2);
  compressionField.writeUInt16BE(compression);

  return Buffer.concat([
    header,
    colorModeLength,
    colorModeData,
    emptySection,
    emptySection,
    compressionField,
    encodeComposite(options.planes, {
      channels,
      compression,
      height: options.height,
      rowBytes: Math.ceil((options.width * depth) / 8),
    }),
  ]);
}

function encodeComposite(
  planes: Buffer,
  options: {
    channels: number;
    compression: number;
    height: number;
    rowBytes: number;
  },
): Buffer {
  if (options.compression === 0) {
    return planes;
  }

  if (options.compression === 1) {
    const rows: Buffer[] = [];
    const table = Buffer.alloc(options.channels * options.height * 2);

    for (
      let offset = 0, row = 0;
      offset < planes.byteLength;
      offset += options.rowBytes, row += 1
    ) {
      const bytes = planes.subarray(
        offset,
        offset + options.rowBytes,
      );
      const encoded = Buffer.concat([
        Buffer.from([bytes.byteLength - 1]),
        bytes,
      ]);
      table.writeUInt16BE(encoded.byteLength, row * 2);
      rows.push(encoded);
    }

    return Buffer.concat([table, ...rows]);
  }

  if (options.compression === 2) {
    return deflateSync(planes);
  }

  const predicted = Buffer.from(planes);

  for (
    let rowOffset = 0;
    rowOffset < planes.byteLength;
    rowOffset += options.rowBytes
  ) {
    for (
      let offset = rowOffset + 1;
      offset < rowOffset + options.rowBytes;
      offset += 1
    ) {
      predicted[offset] =
        ((planes[offset] ?? 0) - (planes[offset - 1] ?? 0) + 256) &
        0xff;
    }
  }

  return deflateSync(predicted);
}

async function expectMetadataStripped(
  body: Uint8Array,
): Promise<void> {
  const metadata = await sharp(body).metadata();

  expect(metadata.exif).toBeUndefined();
  expect(metadata.icc).toBeUndefined();
  expect(metadata.iptc).toBeUndefined();
  expect(metadata.xmp).toBeUndefined();
}

async function* singleChunk(
  bytes: Uint8Array,
): AsyncIterable<Uint8Array> {
  yield bytes;
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
