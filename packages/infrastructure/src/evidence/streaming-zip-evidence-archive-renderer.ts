import type {
  EvidenceArchiveEntry,
  EvidenceArchiveRenderer,
} from "@artist-guild/domain";

const DATA_DESCRIPTOR_FLAG = 0x0008;
const UTF8_FLAG = 0x0800;
const FLAGS = DATA_DESCRIPTOR_FLAG | UTF8_FLAG;
const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;

interface CentralEntry {
  crc32: number;
  localOffset: number;
  name: Uint8Array;
  sizeBytes: number;
}

export class StreamingZipEvidenceArchiveRenderer
  implements EvidenceArchiveRenderer
{
  render(
    entries: readonly EvidenceArchiveEntry[],
  ): AsyncIterable<Uint8Array> {
    if (entries.length === 0 || entries.length > MAX_UINT16) {
      throw new Error("ZIP 항목 수가 올바르지 않습니다.");
    }
    const paths = new Set<string>();
    let projectedSize = 22;
    for (const entry of entries) {
      validateEntry(entry, paths);
      const nameLength = new TextEncoder().encode(entry.path).byteLength;
      projectedSize +=
        30 + nameLength + entry.sizeBytes + 16 + 46 + nameLength;
      if (!Number.isSafeInteger(projectedSize) || projectedSize > MAX_UINT32) {
        throw new Error("ZIP32 전체 크기 한도를 초과했습니다.");
      }
    }

    return renderZip(entries);
  }
}

async function* renderZip(
  entries: readonly EvidenceArchiveEntry[],
): AsyncIterable<Uint8Array> {
  const centralEntries: CentralEntry[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.path);
    const localOffset = offset;
    const localHeader = zipHeader(30 + name.byteLength, (view) => {
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, FLAGS, true);
      view.setUint16(8, 0, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, 0x21, true);
      view.setUint32(14, 0, true);
      view.setUint32(18, 0, true);
      view.setUint32(22, 0, true);
      view.setUint16(26, name.byteLength, true);
      view.setUint16(28, 0, true);
    });
    localHeader.set(name, 30);
    yield localHeader;
    offset += localHeader.byteLength;

    let crc = 0xffffffff;
    let actualSize = 0;
    const body = await entry.openBody();
    for await (const input of body) {
      const chunk = Uint8Array.from(input);
      if (chunk.byteLength === 0) continue;
      actualSize += chunk.byteLength;
      if (actualSize > entry.sizeBytes || actualSize > MAX_UINT32) {
        throw new Error(`ZIP 항목 크기가 일치하지 않습니다: ${entry.path}`);
      }
      crc = updateCrc32(crc, chunk);
      yield chunk;
      offset += chunk.byteLength;
    }
    if (actualSize !== entry.sizeBytes) {
      throw new Error(`ZIP 항목 크기가 일치하지 않습니다: ${entry.path}`);
    }
    const completedCrc = (crc ^ 0xffffffff) >>> 0;
    const descriptor = zipHeader(16, (view) => {
      view.setUint32(0, 0x08074b50, true);
      view.setUint32(4, completedCrc, true);
      view.setUint32(8, actualSize, true);
      view.setUint32(12, actualSize, true);
    });
    yield descriptor;
    offset += descriptor.byteLength;
    centralEntries.push({
      crc32: completedCrc,
      localOffset,
      name,
      sizeBytes: actualSize,
    });
  }

  const centralOffset = offset;
  for (const entry of centralEntries) {
    const header = zipHeader(46 + entry.name.byteLength, (view) => {
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, FLAGS, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      view.setUint16(14, 0x21, true);
      view.setUint32(16, entry.crc32, true);
      view.setUint32(20, entry.sizeBytes, true);
      view.setUint32(24, entry.sizeBytes, true);
      view.setUint16(28, entry.name.byteLength, true);
      view.setUint16(30, 0, true);
      view.setUint16(32, 0, true);
      view.setUint16(34, 0, true);
      view.setUint16(36, 0, true);
      view.setUint32(38, 0, true);
      view.setUint32(42, entry.localOffset, true);
    });
    header.set(entry.name, 46);
    yield header;
    offset += header.byteLength;
  }
  const centralSize = offset - centralOffset;
  if (offset > MAX_UINT32 || centralSize > MAX_UINT32) {
    throw new Error("ZIP32 전체 크기 한도를 초과했습니다.");
  }
  yield zipHeader(22, (view) => {
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(4, 0, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, centralEntries.length, true);
    view.setUint16(10, centralEntries.length, true);
    view.setUint32(12, centralSize, true);
    view.setUint32(16, centralOffset, true);
    view.setUint16(20, 0, true);
  });
}

function validateEntry(entry: EvidenceArchiveEntry, paths: Set<string>): void {
  const name = new TextEncoder().encode(entry.path);
  if (
    !entry.path ||
    entry.path.startsWith("/") ||
    entry.path.includes("\\") ||
    entry.path.split("/").some((part) => part === "" || part === "." || part === "..") ||
    name.byteLength > MAX_UINT16 ||
    paths.has(entry.path)
  ) {
    throw new Error("ZIP 항목 경로가 올바르지 않거나 중복되었습니다.");
  }
  if (!Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes < 0 || entry.sizeBytes > MAX_UINT32) {
    throw new Error("ZIP 항목 크기가 올바르지 않습니다.");
  }
  paths.add(entry.path);
}

function zipHeader(
  size: number,
  write: (view: DataView) => void,
): Uint8Array {
  const bytes = new Uint8Array(size);
  write(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return bytes;
}

const CRC32_TABLE = createCrc32Table();

function createCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
}

function updateCrc32(crc: number, bytes: Uint8Array): number {
  let value = crc;
  for (const byte of bytes) {
    value = (CRC32_TABLE[(value ^ byte) & 0xff]! ^ (value >>> 8)) >>> 0;
  }
  return value;
}
