import { describe, expect, it } from "vitest";

import { StreamingZipEvidenceArchiveRenderer } from "../src/index.js";

describe("StreamingZipEvidenceArchiveRenderer", () => {
  it("renders deterministic UTF-8 ZIP32 entries without buffering source bodies", async () => {
    const renderer = new StreamingZipEvidenceArchiveRenderer();
    let opened = 0;
    const entries = [
      {
        openBody: async () => {
          opened += 1;
          return chunks("hello");
        },
        path: "manifest.json",
        sizeBytes: 5,
      },
      {
        openBody: async () => {
          opened += 1;
          return chunks("원본");
        },
        path: "originals/vault/000001-원본.png",
        sizeBytes: new TextEncoder().encode("원본").byteLength,
      },
    ];

    const first = await collect(renderer.render(entries));
    expect(opened).toBe(2);
    const second = await collect(renderer.render(entries));
    expect(first).toEqual(second);
    expect(readStoredEntries(first)).toEqual({
      "manifest.json": "hello",
      "originals/vault/000001-원본.png": "원본",
    });
    expect(readCentralCrc(first, "manifest.json")).toBe(0x3610a686);
  });

  it("rejects traversal, duplicate paths and mismatched streamed sizes", async () => {
    const renderer = new StreamingZipEvidenceArchiveRenderer();
    expect(() =>
      renderer.render([
        { openBody: async () => chunks("x"), path: "../secret", sizeBytes: 1 },
      ]),
    ).toThrow("ZIP 항목 경로");
    expect(() =>
      renderer.render([
        { openBody: async () => chunks("x"), path: "same", sizeBytes: 1 },
        { openBody: async () => chunks("y"), path: "same", sizeBytes: 1 },
      ]),
    ).toThrow("ZIP 항목 경로");
    await expect(
      collect(
        renderer.render([
          { openBody: async () => chunks("too-long"), path: "entry", sizeBytes: 1 },
        ]),
      ),
    ).rejects.toThrow("ZIP 항목 크기");
  });
});

function chunks(value: string): AsyncIterable<Uint8Array> {
  const bytes = new TextEncoder().encode(value);
  return (async function* () {
    const midpoint = Math.ceil(bytes.byteLength / 2);
    yield bytes.slice(0, midpoint);
    yield bytes.slice(midpoint);
  })();
}

async function collect(input: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of input) {
    chunks.push(chunk);
    size += chunk.byteLength;
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function readStoredEntries(bytes: Uint8Array): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const item of centralEntries(bytes)) {
    const local = view(bytes, item.localOffset);
    expect(local.getUint32(0, true)).toBe(0x04034b50);
    const nameLength = local.getUint16(26, true);
    const extraLength = local.getUint16(28, true);
    const start = item.localOffset + 30 + nameLength + extraLength;
    entries[item.path] = new TextDecoder().decode(
      bytes.slice(start, start + item.sizeBytes),
    );
  }
  return entries;
}

function readCentralCrc(bytes: Uint8Array, path: string): number {
  return centralEntries(bytes).find((entry) => entry.path === path)!.crc32;
}

function centralEntries(bytes: Uint8Array): Array<{
  crc32: number;
  localOffset: number;
  path: string;
  sizeBytes: number;
}> {
  const endOffset = bytes.byteLength - 22;
  const end = view(bytes, endOffset);
  expect(end.getUint32(0, true)).toBe(0x06054b50);
  const count = end.getUint16(10, true);
  let offset = end.getUint32(16, true);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const central = view(bytes, offset);
    expect(central.getUint32(0, true)).toBe(0x02014b50);
    const nameLength = central.getUint16(28, true);
    const extraLength = central.getUint16(30, true);
    const commentLength = central.getUint16(32, true);
    entries.push({
      crc32: central.getUint32(16, true),
      localOffset: central.getUint32(42, true),
      path: new TextDecoder().decode(bytes.slice(offset + 46, offset + 46 + nameLength)),
      sizeBytes: central.getUint32(24, true),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function view(bytes: Uint8Array, offset: number): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.byteLength - offset);
}
