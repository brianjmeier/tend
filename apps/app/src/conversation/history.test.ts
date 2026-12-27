import { describe, expect, test } from "bun:test";

import type { Row } from "../../../../packages/protocol/src/index";
import { HISTORY_BYTES, history } from "./history";

const AT = "2026-11-19T09:00:00.000Z";

const rowOf = (n: number, words = `row ${n}`): Row => ({
  n,
  at: AT,
  row: { kind: "agent", words, ended: { kind: "whole" } },
});

const span = (
  from: number,
  to: number,
  words?: (n: number) => string,
): readonly Row[] =>
  Array.from({ length: to - from }, (_, at) =>
    rowOf(from + at, words === undefined ? undefined : words(from + at)),
  );

const numbers = (rows: readonly Row[]): readonly number[] =>
  rows.map((one) => one.n);

describe("a conversation's history on the page", () => {
  test("earlier pages join the newest in order, with no row twice, and say what is still above", () => {
    const held = history(HISTORY_BYTES);
    held.merge(span(90, 100), "newest");
    held.merge(span(70, 90), "asked");
    held.merge(span(85, 95), "asked");
    expect([numbers(held.rows()), held.navigation()]).toEqual([
      Array.from({ length: 30 }, (_, at) => 70 + at),
      { earlier: { kind: "before", row: 70 }, gaps: [] },
    ]);
    held.merge(span(0, 70), "asked");
    expect(held.navigation().earlier).toBeNull();
  });

  test("a row heard again replaces the one held, so a newer reading of it wins", () => {
    const held = history(HISTORY_BYTES);
    held.merge(span(0, 3), "newest");
    held.merge([rowOf(2, "grown")], "newest");
    expect(
      held.rows().map((one) => (one.row.kind === "agent" ? one.row.words : "")),
    ).toEqual(["row 0", "row 1", "grown"]);
  });

  test("rows missing between two loaded stretches are a gap, named by the row it follows", () => {
    const held = history(HISTORY_BYTES);
    held.merge(span(10, 20), "asked");
    held.merge(span(40, 50), "newest");
    expect(held.navigation()).toEqual({
      earlier: { kind: "before", row: 10 },
      gaps: [19],
    });
    held.merge(span(20, 40), "asked");
    expect(held.navigation()).toEqual({
      earlier: { kind: "before", row: 10 },
      gaps: [],
    });
  });

  test("past its bound it lets go of the stretch least recently seen, never the newest one nor one with rows on screen, and leaves a gap to read again", () => {
    const words = () => "x".repeat(300);
    const held = history(50_000);
    held.merge(span(90, 100, words), "newest");
    held.pin([60]);
    for (let from = 80; from >= 0; from -= 10)
      held.merge(span(from, from + 10, words), "asked");
    held.pin([60]);
    const kept = numbers(held.rows());
    expect(held.bytes()).toBeLessThanOrEqual(50_000);
    expect([
      kept.includes(60),
      kept.includes(99),
      held.navigation().gaps.length > 0,
    ]).toEqual([true, true, true]);
  });

  test("making room for a page checks a live row only once even when several older rows must go", () => {
    const ten = history(HISTORY_BYTES);
    ten.merge(span(20, 30), "newest");
    const held = history(ten.bytes());
    held.merge(span(20, 22), "newest");
    let reads = 0;
    const seenAgain = {
      ...rowOf(22),
      get n() {
        reads += 1;
        return 22;
      },
    };
    held.merge([seenAgain], "newest");
    for (const row of span(23, 30)) held.merge([row], "newest");
    held.pin([22]);
    held.pin([21]);

    reads = 0;
    expect(held.merge(span(15, 20), "asked")).toEqual({ kind: "held" });
    expect(reads).toBeLessThanOrEqual(1);
    expect(numbers(held.rows())).toEqual([
      15, 16, 17, 18, 19, 20, 21, 22, 28, 29,
    ]);
    expect(held.bytes()).toBe(ten.bytes());
    expect(held.navigation().gaps).toEqual([22]);
  });

  test("the rows on screen are kept however old, and the stretch just read is never the one let go", () => {
    const words = () => "y".repeat(300);
    const held = history(75_000);
    held.merge(span(90, 100, words), "newest");
    held.merge(span(0, 10, words), "asked");
    held.pin([3]);
    for (let from = 80; from >= 10; from -= 10)
      held.merge(span(from, from + 10, words), "asked");
    expect([
      numbers(held.rows()).includes(3),
      numbers(held.rows()).includes(10),
      numbers(held.rows()).includes(99),
    ]).toEqual([true, true, true]);
  });

  test("a page that would not fit beside the rows on screen is refused in words and changes nothing", () => {
    const words = () => "z".repeat(2_000);
    const held = history(30_000);
    held.merge(span(98, 100, words), "newest");
    held.pin([98, 99]);
    const before = numbers(held.rows());
    expect(held.merge(span(0, 98, words), "asked")).toEqual({
      kind: "full",
      why: "The rows on screen fill the memory this conversation may hold. Show fewer before reading more.",
    });
    expect(numbers(held.rows())).toEqual(before);
  });

  test("the newest rows keep advancing under the bound while they are on screen", () => {
    const held = history(HISTORY_BYTES);
    for (let end = 10; end < 80; end += 1) {
      held.pin([end - 1]);
      held.merge(
        span(end - 10, end, () => "w".repeat(20_000)),
        "newest",
      );
      expect(held.rows().at(-1)?.n).toBe(end - 1);
      expect(held.bytes()).toBeLessThanOrEqual(HISTORY_BYTES);
    }
  });

  test("its bound is the old 8 MiB of history a conversation's page held, measured as the old page measured it", () => {
    expect(HISTORY_BYTES).toBe(8 * 1024 * 1024);
    const held = history(HISTORY_BYTES);
    held.merge([rowOf(0)], "newest");
    expect(held.bytes()).toBe(
      new TextEncoder().encode(JSON.stringify(rowOf(0))).length * 6,
    );
  });
});

describe("the rows that no longer stand after going back to an earlier message", () => {
  const marker = (n: number, before: number): Row => ({
    n,
    at: AT,
    row: { kind: "wentBack", before },
  });

  test("the numbers a held marker cut are no gap, while a jump the marker does not cover still is", () => {
    const held = history(HISTORY_BYTES);
    held.merge(
      [...span(0, 2), marker(5, 2), ...span(6, 7), marker(9, 7)],
      "newest",
    );
    expect(held.navigation()).toEqual({ earlier: null, gaps: [] });
    held.merge(span(20, 22), "newest");
    expect(held.navigation().gaps).toEqual([9]);
  });

  test("a conversation that went back to its very first message has nothing earlier to read", () => {
    const held = history(HISTORY_BYTES);
    held.merge([marker(4, 0), ...span(5, 7)], "newest");
    expect(held.navigation()).toEqual({ earlier: null, gaps: [] });
  });
});
