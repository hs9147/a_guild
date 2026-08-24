import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { CursorPagination } from "../src/pagination.js";

describe("CursorPagination", () => {
  it("pages deterministically and rejects tampered, cross-scope, and stale offsets", () => {
    const pagination = new CursorPagination("test-cursor-secret-with-at-least-32-characters");
    const first = pagination.page(
      ["a", "b", "c"],
      pagination.parseQuery({ limit: "2" }),
      "works:workspace-1",
    );
    expect(first).toEqual({ items: ["a", "b"], nextCursor: expect.any(String) });
    expect(pagination.page(
      ["a", "b", "c"],
      pagination.parseQuery({ cursor: first.nextCursor, limit: 2 }),
      "works:workspace-1",
    )).toEqual({ items: ["c"], nextCursor: null });
    expect(() => pagination.page(
      ["a", "b", "c"],
      pagination.parseQuery({ cursor: `${first.nextCursor}x`, limit: 2 }),
      "works:workspace-1",
    )).toThrow(/cursor/u);
    expect(() => pagination.page(
      ["a", "b", "c"],
      pagination.parseQuery({ cursor: first.nextCursor, limit: 2 }),
      "cases:workspace-1",
    )).toThrow(/cursor/u);
    expect(() => pagination.page(
      ["a"],
      pagination.parseQuery({ cursor: first.nextCursor, limit: 2 }),
      "works:workspace-1",
    )).toThrow(/범위/u);
  });

  it("issues cursors with the active key while accepting previous and legacy keys during rotation", () => {
    const previous = {
      id: "cursor-2026-08",
      secret: "previous-cursor-secret-with-at-least-32-characters",
    };
    const current = {
      id: "cursor-2026-09",
      secret: "current-cursor-secret-with-at-least-32-characters",
    };
    const beforeRotation = new CursorPagination([previous]);
    const previousCursor = beforeRotation.page(
      ["a", "b", "c"],
      { limit: 1 },
      "works:workspace-1",
    ).nextCursor!;
    const rotated = new CursorPagination([current, previous]);
    const resumed = rotated.page(
      ["a", "b", "c"],
      { cursor: previousCursor, limit: 1 },
      "works:workspace-1",
    );
    const legacyPayload = Buffer.from(JSON.stringify({
      offset: 1,
      scope: "works:workspace-1",
      version: 1,
    }), "utf8").toString("base64url");
    const legacyCursor = `${legacyPayload}.${createHmac("sha256", previous.secret)
      .update(legacyPayload).digest("base64url")}`;

    expect(resumed.items).toEqual(["b"]);
    expect(resumed.nextCursor).toBeTruthy();
    const nextPayload = JSON.parse(
      Buffer.from(resumed.nextCursor!.split(".")[0]!, "base64url").toString("utf8"),
    );
    expect(nextPayload).toMatchObject({
      expiresAt: expect.any(Number),
      issuedAt: expect.any(Number),
      keyId: current.id,
      version: 3,
    });
    expect(rotated.page(
      ["a", "b"],
      { cursor: legacyCursor, limit: 1 },
      "works:workspace-1",
    )).toEqual({ items: ["b"], nextCursor: null });
    expect(() => new CursorPagination([current, current])).toThrow(/중복/u);
  });

  it("rejects expired cursors and cursors issued beyond the allowed clock skew", () => {
    let now = Date.parse("2026-08-20T00:00:00.000Z");
    const key = {
      id: "cursor-expiry",
      secret: "cursor-expiry-secret-with-at-least-32-characters",
    };
    const pagination = new CursorPagination([key], {
      clock: { now: () => new Date(now) },
      maximumClockSkewMs: 1_000,
      ttlMs: 60_000,
    });
    const cursor = pagination.page(["a", "b"], { limit: 1 }, "expiry-scope").nextCursor!;
    now += 59_999;
    expect(pagination.page(
      ["a", "b"],
      { cursor, limit: 1 },
      "expiry-scope",
    ).items).toEqual(["b"]);
    now += 1;
    expect(() => pagination.page(
      ["a", "b"],
      { cursor, limit: 1 },
      "expiry-scope",
    )).toThrow(/cursor/u);

    now = Date.parse("2026-08-20T00:00:00.000Z");
    const futurePayload = Buffer.from(JSON.stringify({
      expiresAt: now + 121_000,
      issuedAt: now + 61_000,
      keyId: key.id,
      offset: 1,
      scope: "expiry-scope",
      version: 3,
    }), "utf8").toString("base64url");
    const futureCursor = `${futurePayload}.${createHmac("sha256", key.secret)
      .update(futurePayload).digest("base64url")}`;
    expect(() => pagination.page(
      ["a", "b"],
      { cursor: futureCursor, limit: 1 },
      "expiry-scope",
    )).toThrow(/cursor/u);
  });

  it("encodes stable keyset positions so newer inserts do not shift the next page", () => {
    const pagination = new CursorPagination("keyset-cursor-secret-with-at-least-32-characters");
    const scope = "works:workspace-keyset";
    const firstQuery = pagination.parseKeysetQuery({ limit: 1 }, scope);
    const first = pagination.keysetPage(
      [{ id: "work-c", updatedAt: "2026-08-20T03:00:00.000Z" }, { id: "work-b", updatedAt: "2026-08-20T02:00:00.000Z" }],
      firstQuery, scope, (item) => ({ id: item.id, sortValue: item.updatedAt }),
    );
    const secondQuery = pagination.parseKeysetQuery({ cursor: first.nextCursor, limit: 1 }, scope);
    expect(secondQuery.after).toEqual({ id: "work-c", sortValue: "2026-08-20T03:00:00.000Z" });
    const allAfterInsert = [
      { id: "work-new", updatedAt: "2026-08-20T04:00:00.000Z" },
      { id: "work-c", updatedAt: "2026-08-20T03:00:00.000Z" },
      { id: "work-b", updatedAt: "2026-08-20T02:00:00.000Z" },
      { id: "work-a", updatedAt: "2026-08-20T01:00:00.000Z" },
    ];
    const candidates = allAfterInsert.filter((item) => item.updatedAt < secondQuery.after!.sortValue).slice(0, 2);
    expect(pagination.keysetPage(candidates, secondQuery, scope, (item) => ({ id: item.id, sortValue: item.updatedAt }))).toEqual({
      items: [{ id: "work-b", updatedAt: "2026-08-20T02:00:00.000Z" }],
      nextCursor: expect.any(String),
    });
  });
});
