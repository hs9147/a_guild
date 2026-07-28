export class BoundedByteReader {
  private current: Uint8Array = new Uint8Array();
  private currentOffset = 0;
  private ended = false;
  private loadedBytes = 0;
  private readonly iterator: AsyncIterator<Uint8Array>;
  consumedBytes = 0;

  constructor(
    source: AsyncIterable<Uint8Array>,
    private readonly maxStreamBytes: number,
    private readonly invalid: (message: string) => never,
  ) {
    this.iterator = source[Symbol.asyncIterator]();
  }

  async readByte(): Promise<number> {
    const bytes = await this.readSome(1);

    if (!bytes) {
      this.invalid("파일 데이터가 중간에 끝났습니다.");
    }

    return bytes[0] ?? 0;
  }

  async readExactly(length: number): Promise<Uint8Array> {
    const result = new Uint8Array(length);
    let offset = 0;

    while (offset < length) {
      const bytes = await this.readSome(length - offset);

      if (!bytes) {
        this.invalid("파일 데이터가 중간에 끝났습니다.");
      }

      result.set(bytes, offset);
      offset += bytes.byteLength;
    }

    return result;
  }

  async readSome(maxLength: number): Promise<Uint8Array | null> {
    if (!Number.isSafeInteger(maxLength) || maxLength <= 0) {
      throw new Error("스트림 읽기 길이가 올바르지 않습니다.");
    }

    while (
      !this.ended &&
      this.currentOffset >= this.current.byteLength
    ) {
      const next = await this.iterator.next();

      if (next.done) {
        this.ended = true;
        break;
      }

      this.loadedBytes += next.value.byteLength;

      if (this.loadedBytes > this.maxStreamBytes) {
        this.invalid("파일 스트림 크기 제한을 초과했습니다.");
      }

      this.current = next.value;
      this.currentOffset = 0;
    }

    if (this.ended) {
      return null;
    }

    const length = Math.min(
      maxLength,
      this.current.byteLength - this.currentOffset,
    );
    const bytes = this.current.subarray(
      this.currentOffset,
      this.currentOffset + length,
    );
    this.currentOffset += length;
    this.consumedBytes += length;
    return bytes;
  }

  async hasRemaining(): Promise<boolean> {
    return (await this.readSome(1)) !== null;
  }
}
