import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { SharpDerivativeTransformer } from "../src/index.js";

describe("SharpDerivativeTransformer", () => {
  it("creates a bounded WebP derivative without source metadata", async () => {
    const source = await sharp({
      create: {
        background: { alpha: 0.8, b: 56, g: 34, r: 12 },
        channels: 4,
        height: 1_000,
        width: 4_000,
      },
    })
      .png()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const transformer = new SharpDerivativeTransformer();

    const result = await transformer.transform(
      "image/png",
      chunks(source, 137),
    );
    const metadata = await sharp(result.body).metadata();

    expect(result).toMatchObject({
      contentType: "image/webp",
      height: 2_048,
      processor: "sharp-webp-v1",
      width: 512,
    });
    expect(metadata.format).toBe("webp");
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
  });

  it("supports only the raster formats handled by the decoder", () => {
    const transformer = new SharpDerivativeTransformer();

    expect(transformer.supports("image/jpeg")).toBe(true);
    expect(transformer.supports("image/png")).toBe(true);
    expect(transformer.supports("image/tiff")).toBe(true);
    expect(transformer.supports("image/webp")).toBe(true);
    expect(transformer.supports("application/pdf")).toBe(false);
    expect(transformer.supports("image/vnd.adobe.photoshop")).toBe(
      false,
    );
  });

  it("rejects input that exceeds its byte limit", async () => {
    const transformer = new SharpDerivativeTransformer({
      maxInputBytes: 3,
    });

    await expect(
      transformer.transform(
        "image/png",
        chunks(Buffer.from("1234"), 2),
      ),
    ).rejects.toThrow("입력 크기가 상한을 초과했습니다.");
  });

  it("rejects malformed raster bytes", async () => {
    const transformer = new SharpDerivativeTransformer();

    await expect(
      transformer.transform(
        "image/png",
        chunks(Buffer.from("not-an-image"), 3),
      ),
    ).rejects.toThrow();
  });
});

async function* chunks(
  input: Uint8Array,
  size: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < input.byteLength; offset += size) {
    yield input.slice(offset, offset + size);
  }
}
