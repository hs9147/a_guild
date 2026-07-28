import { describe, expect, it } from "vitest";

import { WebpStructureValidator } from "../src/index.js";

describe("WebpStructureValidator", () => {
  it("accepts simple lossy and lossless WebP streams", async () => {
    const validator = new WebpStructureValidator();
    const lossy = riff(chunk("VP8 ", vp8Data(2, 3)));
    const lossless = riff(chunk("VP8L", vp8lData(4, 5, false)));

    await expect(validator.validate(fragmented(lossy, 1))).resolves.toEqual({
      validator: "webp-structure-v2",
      verdict: "valid",
    });
    await expect(
      validator.validate(fragmented(lossless, 3)),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("accepts extended static WebP with coherent feature flags", async () => {
    const webp = riff(
      chunk("VP8X", vp8xData(4, 5, 0x18)),
      chunk("VP8L", vp8lData(4, 5, true)),
      chunk("EXIF", Uint8Array.from([1, 2, 3])),
    );
    const lossyAlpha = riff(
      chunk("VP8X", vp8xData(2, 3, 0x10)),
      chunk("ALPH", Uint8Array.from([0])),
      chunk("VP8 ", vp8Data(2, 3)),
    );

    await expect(
      new WebpStructureValidator().validate(fragmented(webp, 2)),
    ).resolves.toMatchObject({ verdict: "valid" });
    await expect(
      new WebpStructureValidator().validate(
        fragmented(lossyAlpha, 3),
      ),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("classifies bytes after the RIFF boundary as a polyglot risk", async () => {
    const webp = concat(
      riff(chunk("VP8 ", vp8Data(1, 1))),
      new TextEncoder().encode("%PDF"),
    );

    await expect(
      new WebpStructureValidator().validate(fragmented(webp, 5)),
    ).resolves.toEqual({
      failureCode: "polyglot_suspected",
      validator: "webp-structure-v2",
      verdict: "invalid",
    });
  });

  it("rejects nonzero padding and incoherent VP8X flags", async () => {
    const paddedExif = chunk(
      "EXIF",
      Uint8Array.from([1, 2, 3]),
      0xff,
    );
    const invalidPadding = riff(
      chunk("VP8X", vp8xData(1, 1, 0x08)),
      chunk("VP8 ", vp8Data(1, 1)),
      paddedExif,
    );
    const mismatchedFlags = riff(
      chunk("VP8X", vp8xData(1, 1, 0x10)),
      chunk("VP8 ", vp8Data(1, 1)),
    );
    const misplacedAlpha = riff(
      chunk("VP8X", vp8xData(1, 1, 0x10)),
      chunk("ALPH", Uint8Array.from([0])),
      chunk("ICCP", Uint8Array.from([1, 2])),
      chunk("VP8 ", vp8Data(1, 1)),
    );

    await expect(
      new WebpStructureValidator().validate(
        fragmented(invalidPadding, 11),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator().validate(
        fragmented(misplacedAlpha, 11),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator().validate(
        fragmented(mismatchedFlags, 11),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("accepts bounded lossy and lossless animated WebP", async () => {
    const lossy = riff(
      chunk("VP8X", vp8xData(4, 4, 0x02)),
      chunk("ANIM", animData(2)),
      chunk(
        "ANMF",
        anmfData(
          0,
          0,
          4,
          4,
          100,
          0,
          chunk("VP8 ", vp8Data(4, 4)),
        ),
      ),
      chunk(
        "ANMF",
        anmfData(
          2,
          2,
          2,
          2,
          50,
          3,
          chunk("VP8 ", vp8Data(2, 2)),
        ),
      ),
    );
    const losslessAlpha = riff(
      chunk("VP8X", vp8xData(2, 2, 0x12)),
      chunk("ANIM", animData()),
      chunk(
        "ANMF",
        anmfData(
          0,
          0,
          2,
          2,
          0,
          0,
          chunk("VP8L", vp8lData(2, 2, true)),
        ),
      ),
    );
    const lossyAlpha = riff(
      chunk("VP8X", vp8xData(2, 2, 0x12)),
      chunk("ANIM", animData()),
      chunk(
        "ANMF",
        anmfData(
          0,
          0,
          2,
          2,
          100,
          0,
          chunk(
            "ALPH",
            Uint8Array.from([0, 0xff, 0xff, 0xff, 0xff]),
          ),
          chunk("VP8 ", vp8Data(2, 2)),
        ),
      ),
    );

    await expect(
      new WebpStructureValidator().validate(fragmented(lossy, 1)),
    ).resolves.toEqual({
      validator: "webp-structure-v2",
      verdict: "valid",
    });
    await expect(
      new WebpStructureValidator().validate(
        fragmented(losslessAlpha, 7),
      ),
    ).resolves.toMatchObject({ verdict: "valid" });
    await expect(
      new WebpStructureValidator().validate(
        fragmented(lossyAlpha, 3),
      ),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("rejects malformed animation layout, frame bounds and subchunks", async () => {
    const missingAnim = riff(
      chunk("VP8X", vp8xData(2, 2, 0x02)),
      chunk(
        "ANMF",
        anmfData(
          0,
          0,
          2,
          2,
          100,
          0,
          chunk("VP8 ", vp8Data(2, 2)),
        ),
      ),
    );
    const outsideCanvas = animatedWebp(
      2,
      2,
      anmfData(
        2,
        0,
        2,
        2,
        100,
        0,
        chunk("VP8 ", vp8Data(2, 2)),
      ),
    );
    const mismatchedBitstream = animatedWebp(
      2,
      2,
      anmfData(
        0,
        0,
        2,
        2,
        100,
        0,
        chunk("VP8 ", vp8Data(1, 1)),
      ),
    );
    const reservedFrameFlags = animatedWebp(
      2,
      2,
      anmfData(
        0,
        0,
        2,
        2,
        100,
        4,
        chunk("VP8 ", vp8Data(2, 2)),
      ),
    );
    const alphaWithLossless = riff(
      chunk("VP8X", vp8xData(2, 2, 0x12)),
      chunk("ANIM", animData()),
      chunk(
        "ANMF",
        anmfData(
          0,
          0,
          2,
          2,
          100,
          0,
          chunk("ALPH", Uint8Array.from([0])),
          chunk("VP8L", vp8lData(2, 2, true)),
        ),
      ),
    );
    const truncatedRawAlpha = riff(
      chunk("VP8X", vp8xData(2, 2, 0x12)),
      chunk("ANIM", animData()),
      chunk(
        "ANMF",
        anmfData(
          0,
          0,
          2,
          2,
          100,
          0,
          chunk("ALPH", Uint8Array.from([0])),
          chunk("VP8 ", vp8Data(2, 2)),
        ),
      ),
    );

    for (const webp of [
      missingAnim,
      outsideCanvas,
      mismatchedBitstream,
      reservedFrameFlags,
      alphaWithLossless,
      truncatedRawAlpha,
    ]) {
      await expect(
        new WebpStructureValidator().validate(fragmented(webp, 5)),
      ).resolves.toMatchObject({
        failureCode: "file_structure_invalid",
        verdict: "invalid",
      });
    }
  });

  it("enforces animation frame, duration, decoded-pixel and nested chunk limits", async () => {
    const frame = anmfData(
      0,
      0,
      2,
      2,
      100,
      0,
      chunk("VP8 ", vp8Data(2, 2)),
    );
    const twoFrames = animatedWebp(2, 2, frame, frame);
    const oneFrame = animatedWebp(2, 2, frame);

    await expect(
      new WebpStructureValidator({
        maxAnimationFrames: 1,
      }).validate(fragmented(twoFrames, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator({
        maxAnimationDurationMs: 99,
      }).validate(fragmented(oneFrame, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator({
        maxAnimationDecodedPixels: 3,
      }).validate(fragmented(oneFrame, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator({
        maxChunks: 3,
      }).validate(fragmented(oneFrame, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("rejects chunk, stream and pixel limits", async () => {
    const webp = riff(chunk("VP8 ", vp8Data(11, 10)));

    await expect(
      new WebpStructureValidator({ maxChunkBytes: 4 }).validate(
        fragmented(webp, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator({ maxStreamBytes: 16 }).validate(
        fragmented(webp, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new WebpStructureValidator({
        maxHeight: 20,
        maxPixels: 100,
        maxWidth: 20,
      }).validate(fragmented(webp, 8)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    const tooManyChunks = riff(
      chunk("VP8X", vp8xData(1, 1, 0)),
      chunk("VP8 ", vp8Data(1, 1)),
      chunk("TEST", Uint8Array.from([1, 2])),
    );
    await expect(
      new WebpStructureValidator({ maxChunks: 2 }).validate(
        fragmented(tooManyChunks, 8),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("propagates object-stream failures for queue retry", async () => {
    const failedStream = (async function* () {
      yield new TextEncoder().encode("RIFF");
      throw new Error("webp stream interrupted");
    })();

    await expect(
      new WebpStructureValidator().validate(failedStream),
    ).rejects.toThrow("webp stream interrupted");
  });
});

function riff(...chunks: readonly Uint8Array[]): Uint8Array {
  const body = concat(new TextEncoder().encode("WEBP"), ...chunks);
  const header = new Uint8Array(8);
  header.set(new TextEncoder().encode("RIFF"), 0);
  writeUint32Le(header, 4, body.byteLength);
  return concat(header, body);
}

function chunk(
  type: string,
  data: Uint8Array,
  padding = 0,
): Uint8Array {
  const padLength = data.byteLength % 2;
  const result = new Uint8Array(8 + data.byteLength + padLength);
  result.set(new TextEncoder().encode(type), 0);
  writeUint32Le(result, 4, data.byteLength);
  result.set(data, 8);

  if (padLength === 1) {
    result[result.byteLength - 1] = padding;
  }

  return result;
}

function vp8Data(width: number, height: number): Uint8Array {
  const data = new Uint8Array(10);
  data[3] = 0x9d;
  data[4] = 0x01;
  data[5] = 0x2a;
  data[6] = width & 0xff;
  data[7] = (width >>> 8) & 0x3f;
  data[8] = height & 0xff;
  data[9] = (height >>> 8) & 0x3f;
  return data;
}

function vp8lData(
  width: number,
  height: number,
  alpha: boolean,
): Uint8Array {
  const data = new Uint8Array(5);
  const bits =
    ((width - 1) & 0x3fff) |
    (((height - 1) & 0x3fff) << 14) |
    (alpha ? 1 << 28 : 0);
  data[0] = 0x2f;
  writeUint32Le(data, 1, bits);
  return data;
}

function vp8xData(
  width: number,
  height: number,
  flags: number,
): Uint8Array {
  const data = new Uint8Array(10);
  data[0] = flags;
  writeUint24Le(data, 4, width - 1);
  writeUint24Le(data, 7, height - 1);
  return data;
}

function animData(loopCount = 0): Uint8Array {
  const data = new Uint8Array(6);
  data[4] = loopCount & 0xff;
  data[5] = (loopCount >>> 8) & 0xff;
  return data;
}

function anmfData(
  x: number,
  y: number,
  width: number,
  height: number,
  durationMs: number,
  flags: number,
  ...subchunks: readonly Uint8Array[]
): Uint8Array {
  if (x % 2 !== 0 || y % 2 !== 0) {
    throw new Error("WebP frame 좌표는 짝수여야 합니다.");
  }

  const header = new Uint8Array(16);
  writeUint24Le(header, 0, x / 2);
  writeUint24Le(header, 3, y / 2);
  writeUint24Le(header, 6, width - 1);
  writeUint24Le(header, 9, height - 1);
  writeUint24Le(header, 12, durationMs);
  header[15] = flags;
  return concat(header, ...subchunks);
}

function animatedWebp(
  width: number,
  height: number,
  ...frames: readonly Uint8Array[]
): Uint8Array {
  return riff(
    chunk("VP8X", vp8xData(width, height, 0x02)),
    chunk("ANIM", animData()),
    ...frames.map((frame) => chunk("ANMF", frame)),
  );
}

function writeUint24Le(
  target: Uint8Array,
  offset: number,
  value: number,
): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
}

function writeUint32Le(
  target: Uint8Array,
  offset: number,
  value: number,
): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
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
