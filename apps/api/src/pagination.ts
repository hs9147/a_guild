import { createHmac, timingSafeEqual } from "node:crypto";

import { DomainValidationError } from "@artist-guild/domain";
import { z } from "zod";

export interface CursorPageQuery {
  cursor?: string;
  limit: number;
}
export interface KeysetPosition { id: string; sortValue: string; }
export interface KeysetPageQuery extends CursorPageQuery { after?: KeysetPosition; legacyOffset?: number; }

export interface CursorSigningKey {
  id: string;
  secret: string;
}

export interface CursorPaginationOptions {
  clock?: { now(): Date };
  maximumClockSkewMs?: number;
  ttlMs?: number;
}

const querySchema = z.object({
  cursor: z.string().min(20).max(2_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const legacyPayloadSchema = z.object({
  offset: z.number().int().min(1),
  scope: z.string().min(1).max(1_000),
  version: z.literal(1),
});
const version2PayloadSchema = z.object({
  keyId: z.string().min(1).max(100),
  offset: z.number().int().min(1),
  scope: z.string().min(1).max(1_000),
  version: z.literal(2),
});
const payloadSchema = z.object({
  expiresAt: z.number().int().positive(),
  issuedAt: z.number().int().positive(),
  keyId: z.string().min(1).max(100),
  offset: z.number().int().min(1),
  scope: z.string().min(1).max(1_000),
  version: z.literal(3),
});
const keysetPayloadSchema = z.object({
  expiresAt: z.number().int().positive(), issuedAt: z.number().int().positive(),
  keyId: z.string().min(1).max(100), mode: z.literal("keyset"),
  position: z.object({ id: z.string().min(1).max(500), sortValue: z.string().min(1).max(500) }),
  scope: z.string().min(1).max(1_000), version: z.literal(4),
});

export class CursorPagination {
  private readonly keys: readonly CursorSigningKey[];
  private readonly clock: { now(): Date };
  private readonly maximumClockSkewMs: number;
  private readonly ttlMs: number;

  constructor(
    keys: readonly CursorSigningKey[] | string,
    options: CursorPaginationOptions = {},
  ) {
    this.keys = normalizeKeys(keys);
    this.clock = options.clock ?? { now: () => new Date() };
    this.ttlMs = bounded(options.ttlMs, 24 * 60 * 60_000, 60_000, 7 * 86_400_000, "cursor TTL");
    this.maximumClockSkewMs = bounded(
      options.maximumClockSkewMs,
      60_000,
      0,
      5 * 60_000,
      "cursor clock skew",
    );
  }

  parseQuery(value: unknown): CursorPageQuery {
    const parsed = querySchema.parse(value);
    return {
      ...(parsed.cursor ? { cursor: parsed.cursor } : {}),
      limit: parsed.limit,
    };
  }

  parseKeysetQuery(value: unknown, scope: string): KeysetPageQuery {
    const query = this.parseQuery(value);
    if (!query.cursor) return query;
    const payload = this.parseSignedPayload(query.cursor);
    const parsed = keysetPayloadSchema.safeParse(payload.value);
    if (parsed.success) {
      this.requireSignedPolicy(payload.encoded, payload.signature, parsed.data, scope);
      return { after: parsed.data.position, cursor: query.cursor, limit: query.limit };
    }
    return { cursor: query.cursor, legacyOffset: this.decode(query.cursor, scope), limit: query.limit };
  }

  keysetPage<T>(items: readonly T[], query: KeysetPageQuery, scope: string, position: (item: T) => KeysetPosition): { items: T[]; nextCursor: null | string } {
    const pageItems = items.slice(0, query.limit);
    const last = pageItems.at(-1);
    return {
      items: structuredClone(pageItems),
      nextCursor: items.length > query.limit && last ? this.encodeKeyset(scope, position(last)) : null,
    };
  }

  page<T>(
    items: readonly T[],
    query: CursorPageQuery,
    scope: string,
  ): { items: T[]; nextCursor: null | string } {
    const offset = query.cursor ? this.decode(query.cursor, scope) : 0;
    if (offset > items.length) {
      throw new DomainValidationError("목록 cursor가 현재 결과 범위를 벗어났습니다.");
    }
    const pageItems = items.slice(offset, offset + query.limit);
    const nextOffset = offset + pageItems.length;
    return {
      items: structuredClone(pageItems),
      nextCursor:
        nextOffset < items.length
          ? this.encode({ offset: nextOffset, scope })
          : null,
    };
  }

  private decode(cursor: string, expectedScope: string): number {
    const { encoded, signature, value: payload } = this.parseSignedPayload(cursor);
    const parsed = payloadSchema.safeParse(payload);
    if (parsed.success) {
      const key = this.keys.find((candidate) => candidate.id === parsed.data.keyId);
      if (!key || !this.verify(encoded, signature, key)) return invalidCursor();
      if (parsed.data.scope !== expectedScope) return invalidCursor();
      const now = this.clock.now().getTime();
      if (
        !Number.isFinite(now) ||
        parsed.data.expiresAt <= parsed.data.issuedAt ||
        parsed.data.expiresAt - parsed.data.issuedAt > this.ttlMs ||
        parsed.data.issuedAt > now + this.maximumClockSkewMs ||
        parsed.data.expiresAt <= now
      ) {
        return invalidCursor();
      }
      return parsed.data.offset;
    }
    const version2 = version2PayloadSchema.safeParse(payload);
    if (version2.success) {
      const key = this.keys.find((candidate) => candidate.id === version2.data.keyId);
      if (!key || !this.verify(encoded, signature, key)) return invalidCursor();
      if (version2.data.scope !== expectedScope) return invalidCursor();
      return version2.data.offset;
    }
    const legacy = legacyPayloadSchema.safeParse(payload);
    if (!legacy.success || !this.keys.some((key) => this.verify(encoded, signature, key))) {
      return invalidCursor();
    }
    if (legacy.data.scope !== expectedScope) return invalidCursor();
    return legacy.data.offset;
  }

  private parseSignedPayload(cursor: string): { encoded: string; signature: string; value: unknown } {
    const [encoded, signature, extra] = cursor.split(".");
    if (!encoded || !signature || extra !== undefined) return invalidCursor();
    try { return { encoded, signature, value: JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) }; }
    catch { return invalidCursor(); }
  }

  private requireSignedPolicy(encoded: string, signature: string, data: { expiresAt: number; issuedAt: number; keyId: string; scope: string }, scope: string): void {
    const key = this.keys.find((candidate) => candidate.id === data.keyId);
    if (!key || !this.verify(encoded, signature, key) || data.scope !== scope) return invalidCursor();
    const now = this.clock.now().getTime();
    if (!Number.isFinite(now) || data.expiresAt <= data.issuedAt || data.expiresAt - data.issuedAt > this.ttlMs || data.issuedAt > now + this.maximumClockSkewMs || data.expiresAt <= now) return invalidCursor();
  }

  private encode(payload: Pick<z.infer<typeof payloadSchema>, "offset" | "scope">): string {
    const active = this.keys[0]!;
    const issuedAt = this.clock.now().getTime();
    if (!Number.isFinite(issuedAt)) throw new Error("cursor 발급 시각이 올바르지 않습니다.");
    const encoded = Buffer.from(JSON.stringify({
      ...payload,
      expiresAt: issuedAt + this.ttlMs,
      issuedAt,
      keyId: active.id,
      version: 3,
    }), "utf8").toString("base64url");
    return `${encoded}.${this.sign(encoded, active)}`;
  }

  private sign(encoded: string, key: CursorSigningKey): string {
    return createHmac("sha256", key.secret).update(encoded).digest("base64url");
  }

  private encodeKeyset(scope: string, position: KeysetPosition): string {
    const active = this.keys[0]!; const issuedAt = this.clock.now().getTime();
    const encoded = Buffer.from(JSON.stringify({ expiresAt: issuedAt + this.ttlMs, issuedAt, keyId: active.id, mode: "keyset", position, scope, version: 4 }), "utf8").toString("base64url");
    return `${encoded}.${this.sign(encoded, active)}`;
  }

  private verify(encoded: string, signature: string, key: CursorSigningKey): boolean {
    const actualBytes = Buffer.from(signature, "base64url");
    const expectedBytes = Buffer.from(this.sign(encoded, key), "base64url");
    return actualBytes.byteLength === expectedBytes.byteLength &&
      timingSafeEqual(actualBytes, expectedBytes);
  }
}

function bounded(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum) {
    throw new Error(`${label} 설정이 올바르지 않습니다.`);
  }
  return result;
}

function normalizeKeys(input: readonly CursorSigningKey[] | string): readonly CursorSigningKey[] {
  const candidate = typeof input === "string" ? [{ id: "legacy", secret: input }] : input;
  if (candidate.length === 0 || candidate.length > 10) {
    throw new Error("cursor 서명 키는 1개 이상 10개 이하여야 합니다.");
  }
  const ids = new Set<string>();
  return candidate.map((key) => {
    const id = key.id.trim();
    const secret = key.secret.trim();
    if (!/^[A-Za-z0-9_-]{1,100}$/u.test(id) || ids.has(id)) {
      throw new Error("cursor 서명 키 식별자가 올바르지 않거나 중복되었습니다.");
    }
    if (secret.length < 32) throw new Error("cursor 서명 비밀은 32자 이상이어야 합니다.");
    ids.add(id);
    return { id, secret };
  });
}

function invalidCursor(): never {
  throw new DomainValidationError("목록 cursor가 올바르지 않거나 다른 조회에 속합니다.");
}
