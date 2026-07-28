import { describe, expect, it } from "vitest";

import { PdfSandboxValidator } from "../src/index.js";

describe("PdfSandboxValidator", () => {
  it("accepts bounded PDF 1.7 documents in fragmented streams", async () => {
    const validator = new PdfSandboxValidator();

    await expect(
      validator.validate(fragmented(createPdf(), 1)),
    ).resolves.toEqual({
      validator: "pdfjs-sandbox-v1",
      verdict: "valid",
    });
    await expect(
      validator.validate(
        fragmented(createPdf({ pageCount: 2 }), 17),
      ),
    ).resolves.toMatchObject({ verdict: "valid" });
    await expect(
      validator.validate(fragmented(createXrefStreamPdf(), 7)),
    ).resolves.toMatchObject({ verdict: "valid" });
  });

  it("rejects invalid headers, startxref values and missing EOF markers", async () => {
    const invalidHeader = createPdf();
    invalidHeader[5] = "9".charCodeAt(0);
    const invalidStartXref = replaceAscii(
      createPdf(),
      /startxref\n[0-9]+/,
      "startxref\n999999",
    );
    const wrongStartXref = replaceAscii(
      createPdf(),
      /startxref\n[0-9]+/,
      "startxref\n0",
    );
    const missingEof = createPdf().subarray(
      0,
      createPdf().byteLength - 6,
    );

    for (const bytes of [
      invalidHeader,
      invalidStartXref,
      wrongStartXref,
      missingEof,
    ]) {
      await expect(
        new PdfSandboxValidator().validate(fragmented(bytes, 13)),
      ).resolves.toMatchObject({
        failureCode: "file_structure_invalid",
        verdict: "invalid",
      });
    }
  });

  it("classifies non-whitespace after the final EOF marker as polyglot risk", async () => {
    const polyglot = concat(
      createPdf(),
      new TextEncoder().encode("<svg"),
    );

    await expect(
      new PdfSandboxValidator().validate(
        fragmented(polyglot, 11),
      ),
    ).resolves.toEqual({
      failureCode: "polyglot_suspected",
      validator: "pdfjs-sandbox-v1",
      verdict: "invalid",
    });
  });

  it("rejects document JavaScript actions and embedded files", async () => {
    await expect(
      new PdfSandboxValidator().validate(
        fragmented(createPdf({ javascript: true }), 19),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PdfSandboxValidator().validate(
        fragmented(createPdf({ attachment: true }), 19),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("enforces page, dimension and operator limits", async () => {
    await expect(
      new PdfSandboxValidator({ maxPages: 1 }).validate(
        fragmented(createPdf({ pageCount: 2 }), 23),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PdfSandboxValidator({ maxPageDimension: 99 }).validate(
        fragmented(createPdf(), 23),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PdfSandboxValidator({ maxOperators: 1 }).validate(
        fragmented(createPdf({ content: "q\nQ\n" }), 23),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("enforces input and parser time limits", async () => {
    const pdf = createPdf();

    await expect(
      new PdfSandboxValidator({
        maxStreamBytes: pdf.byteLength - 1,
      }).validate(fragmented(pdf, 29)),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
    await expect(
      new PdfSandboxValidator({ timeoutMs: 1 }).validate(
        fragmented(pdf, 29),
      ),
    ).resolves.toMatchObject({
      failureCode: "file_structure_invalid",
      verdict: "invalid",
    });
  });

  it("propagates object-stream failures for queue retry", async () => {
    const failedStream = (async function* () {
      yield new TextEncoder().encode("%PDF-1.7\n");
      throw new Error("pdf stream interrupted");
    })();

    await expect(
      new PdfSandboxValidator().validate(failedStream),
    ).rejects.toThrow("pdf stream interrupted");
  });
});

interface PdfOptions {
  attachment?: boolean;
  content?: string;
  javascript?: boolean;
  pageCount?: number;
}

function createPdf(options: PdfOptions = {}): Uint8Array {
  const pageCount = options.pageCount ?? 1;
  const content = options.content ?? "";
  const objects = new Map<number, string>();
  let nextObject = 3 + pageCount * 2;
  const nameTrees: string[] = [];

  if (options.javascript) {
    const javascriptObject = nextObject;
    nextObject += 1;
    nameTrees.push(
      `/JavaScript << /Names [(startup) ${javascriptObject} 0 R] >>`,
    );
    objects.set(
      javascriptObject,
      "<< /S /JavaScript /JS (app.alert\\(1\\)) >>",
    );
  }

  if (options.attachment) {
    const fileSpecObject = nextObject;
    const embeddedFileObject = nextObject + 1;
    nextObject += 2;
    nameTrees.push(
      `/EmbeddedFiles << /Names [(sample.txt) ${fileSpecObject} 0 R] >>`,
    );
    objects.set(
      fileSpecObject,
      `<< /Type /Filespec /F (sample.txt) /EF << /F ${embeddedFileObject} 0 R >> >>`,
    );
    objects.set(
      embeddedFileObject,
      "<< /Type /EmbeddedFile /Length 1 >>\nstream\nx\nendstream",
    );
  }

  const catalogExtra =
    nameTrees.length > 0
      ? `/Names << ${nameTrees.join(" ")} >>`
      : "";
  const pageReferences: string[] = [];

  objects.set(
    1,
    `<< /Type /Catalog /Pages 2 0 R ${catalogExtra} >>`,
  );

  for (let index = 0; index < pageCount; index += 1) {
    const pageObject = 3 + index * 2;
    const contentObject = pageObject + 1;
    pageReferences.push(`${pageObject} 0 R`);
    objects.set(
      pageObject,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents ${contentObject} 0 R >>`,
    );
    objects.set(
      contentObject,
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}endstream`,
    );
  }

  objects.set(
    2,
    `<< /Type /Pages /Kids [${pageReferences.join(" ")}] /Count ${pageCount} >>`,
  );

  const sortedObjects = [...objects.entries()].sort(
    ([left], [right]) => left - right,
  );
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n", "latin1")];
  const offsets = new Map<number, number>();
  let length = parts[0]?.byteLength ?? 0;

  for (const [objectNumber, body] of sortedObjects) {
    offsets.set(objectNumber, length);
    const object = Buffer.from(
      `${objectNumber} 0 obj\n${body}\nendobj\n`,
      "latin1",
    );
    parts.push(object);
    length += object.byteLength;
  }

  const xrefOffset = length;
  const size = Math.max(...objects.keys()) + 1;
  const xrefEntries = ["0000000000 65535 f "];

  for (let objectNumber = 1; objectNumber < size; objectNumber += 1) {
    const offset = offsets.get(objectNumber);
    xrefEntries.push(
      offset === undefined
        ? "0000000000 00000 f "
        : `${offset.toString().padStart(10, "0")} 00000 n `,
    );
  }

  parts.push(
    Buffer.from(
      `xref\n0 ${size}\n${xrefEntries.join("\n")}\ntrailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      "latin1",
    ),
  );

  return Uint8Array.from(Buffer.concat(parts));
}

function createXrefStreamPdf(): Uint8Array {
  const bodies = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\nendstream",
  ];
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n", "latin1")];
  const offsets = [0];
  let length = parts[0]?.byteLength ?? 0;

  bodies.forEach((body, index) => {
    offsets.push(length);
    const object = Buffer.from(
      `${index + 1} 0 obj\n${body}\nendobj\n`,
      "latin1",
    );
    parts.push(object);
    length += object.byteLength;
  });

  const xrefOffset = length;
  offsets.push(xrefOffset);
  const entries = Buffer.alloc(6 * 7);

  entries[0] = 0;
  entries.writeUInt32BE(0, 1);
  entries.writeUInt16BE(65_535, 5);

  for (let objectNumber = 1; objectNumber <= 5; objectNumber += 1) {
    const entryOffset = objectNumber * 7;
    entries[entryOffset] = 1;
    entries.writeUInt32BE(offsets[objectNumber] ?? 0, entryOffset + 1);
    entries.writeUInt16BE(0, entryOffset + 5);
  }

  parts.push(
    Buffer.from(
      `5 0 obj\n<< /Type /XRef /Size 6 /Root 1 0 R /W [1 4 2] /Length ${entries.byteLength} >>\nstream\n`,
      "latin1",
    ),
    entries,
    Buffer.from(
      `\nendstream\nendobj\nstartxref\n${xrefOffset}\n%%EOF\n`,
      "latin1",
    ),
  );

  return Uint8Array.from(Buffer.concat(parts));
}

function replaceAscii(
  bytes: Uint8Array,
  pattern: RegExp,
  replacement: string,
): Uint8Array {
  return Uint8Array.from(
    Buffer.from(
      Buffer.from(bytes).toString("latin1").replace(
        pattern,
        replacement,
      ),
      "latin1",
    ),
  );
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
