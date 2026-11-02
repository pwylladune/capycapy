import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, InvalidCursorError, lapOrder, page } from "../src/feed.ts";

const items = Array.from({ length: 23 }, (_, i) => i);

describe("lapOrder", () => {
  it("is a permutation of the whole collection", () => {
    const order = [...lapOrder(items.length, "s", 0)];
    expect(order.toSorted((a, b) => a - b)).toEqual(items);
  });

  it("is deterministic per seed and lap, and differs across laps and seeds", () => {
    expect(lapOrder(23, "s", 3)).toEqual(lapOrder(23, "s", 3));
    expect(lapOrder(23, "s", 3)).not.toEqual(lapOrder(23, "s", 4));
    expect(lapOrder(23, "s", 3)).not.toEqual(lapOrder(23, "t", 3));
  });
});

describe("page", () => {
  it("never ends and shows every item exactly once per lap", () => {
    for (let lap = 0; lap < 5; lap++) {
      const seen = page(items, "seed", lap * items.length, items.length);
      expect(seen.toSorted((a, b) => a - b)).toEqual(items);
    }
  });

  it("gives the same sequence however it is paged", () => {
    const whole = page(items, "seed", 0, 100);
    const paged: number[] = [];
    for (let offset = 0; offset < 100; offset += 7) paged.push(...page(items, "seed", offset, 7));
    expect(paged.slice(0, 100)).toEqual(whole);
  });

  it("handles an empty collection", () => {
    expect(page([], "seed", 0, 10)).toEqual([]);
  });
});

describe("cursor", () => {
  it("round-trips", () => {
    const c = { seed: "abc.D-9_", offset: 123456 };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
  });

  it.each([
    ["garbage", "!!!"],
    ["wrong version", Buffer.from("2:0:seed").toString("base64url")],
    ["negative offset", Buffer.from("1:-5:seed").toString("base64url")],
    ["fractional offset", Buffer.from("1:1.5:seed").toString("base64url")],
    ["unsafe offset", Buffer.from(`1:${2 ** 60}:seed`).toString("base64url")],
    ["empty seed", Buffer.from("1:0:").toString("base64url")],
    ["bad seed chars", Buffer.from("1:0:a b").toString("base64url")],
  ])("rejects %s", (_, raw) => {
    expect(() => decodeCursor(raw)).toThrow(InvalidCursorError);
  });
});
