import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { PdfDerivativeTransformer } from "../src/index.js";

describe("PdfDerivativeTransformer", () => {
  it("renders the first PDF page to a bounded metadata-free WebP", async () => {
    const transformer = new PdfDerivativeTransformer({
      maxDimension: 200,
      renderScale: 2,
    });
    const result = await transformer.transform(
      "application/pdf",
      fragmented(createPdf(400, 200), 11),
    );
    const metadata = await sharp(result.body).metadata();
    const pixel = await sharp(result.body)
      .extract({ height: 1, left: 50, top: 50, width: 1 })
      .removeAlpha()
      .raw()
      .toBuffer();

    expect(result.contentType).toBe("image/webp");
    expect(result.processor).toBe("pdfjs-webp-v1");
    expect(result.width).toBe(200);
    expect(result.height).toBe(100);
    expect(metadata.format).toBe("webp");
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(pixel[0]).toBeGreaterThan(200);
    expect(pixel[1]).toBeLessThan(40);
    expect(pixel[2]).toBeLessThan(40);
  });

  it("supports only PDF and rejects unsupported or oversized input", async () => {
    const transformer = new PdfDerivativeTransformer({
      maxInputBytes: 16,
    });

    expect(transformer.supports("application/pdf; charset=binary")).toBe(
      true,
    );
    expect(transformer.supports("image/png")).toBe(false);
    await expect(
      transformer.transform("image/png", [new Uint8Array([1])]),
    ).rejects.toThrow("Content-Type");
    await expect(
      transformer.transform("application/pdf", [
        new Uint8Array(17),
      ]),
    ).rejects.toThrow("입력 크기");
  });

  it("rejects malformed documents and oversized output", async () => {
    await expect(
      new PdfDerivativeTransformer().transform(
        "application/pdf",
        [new TextEncoder().encode("%PDF-bad")],
      ),
    ).rejects.toThrow();
    await expect(
      new PdfDerivativeTransformer({
        maxOutputBytes: 8,
      }).transform("application/pdf", [createPdf(100, 100)]),
    ).rejects.toThrow("출력 크기");
  });
});

function createPdf(width: number, height: number): Uint8Array {
  const content = `1 0 0 rg\n0 0 ${width} ${height} re\nf\n`;
  const objects = new Map<number, string>([
    [1, "<< /Type /Catalog /Pages 2 0 R >>"],
    [2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      3,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R >>`,
    ],
    [
      4,
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}endstream`,
    ],
  ]);
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n", "latin1")];
  const offsets = new Map<number, number>();
  let length = parts[0]?.byteLength ?? 0;

  for (const [objectNumber, body] of objects) {
    offsets.set(objectNumber, length);
    const object = Buffer.from(
      `${objectNumber} 0 obj\n${body}\nendobj\n`,
      "latin1",
    );
    parts.push(object);
    length += object.byteLength;
  }

  const xrefOffset = length;
  const xrefEntries = ["0000000000 65535 f "];

  for (let objectNumber = 1; objectNumber <= objects.size; objectNumber += 1) {
    const offset = offsets.get(objectNumber);

    if (offset === undefined) {
      throw new Error("PDF test object offset이 없습니다.");
    }

    xrefEntries.push(
      `${offset.toString().padStart(10, "0")} 00000 n `,
    );
  }

  parts.push(
    Buffer.from(
      `xref\n0 ${objects.size + 1}\n${xrefEntries.join("\n")}\ntrailer\n<< /Size ${objects.size + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      "latin1",
    ),
  );
  return Uint8Array.from(Buffer.concat(parts));
}

async function* fragmented(
  bytes: Uint8Array,
  chunkSize: number,
): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}
