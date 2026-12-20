import { describe, expect, test } from "bun:test";

import type {
  Row,
  TranscriptRow,
} from "../../../../packages/protocol/src/index";
import {
  earlierWords,
  NOTHING_REVEALED,
  revealedMore,
  shownOf,
  WINDOW,
} from "./window";

const AT = "2026-11-19T09:00:00.000Z";

const said = (n: number): Row => ({
  n,
  at: AT,
  row: { kind: "agent", words: `row ${n}`, ended: { kind: "whole" } },
});

const rowsOf = (
  count: number,
  marks: Readonly<Record<number, TranscriptRow>> = {},
): readonly Row[] =>
  Array.from({ length: count }, (_, n) =>
    marks[n] === undefined ? said(n) : { n, at: AT, row: marks[n]! },
  );

const COMPACTED: TranscriptRow = {
  kind: "compacted",
  summary: { kind: "unsaid" },
};

describe("the window of rows a long conversation shows", () => {
  test("is the old 200 rows from the newest, and says how many earlier it would show and how many are above", () => {
    const shown = shownOf(rowsOf(500), NOTHING_REVEALED, false);
    expect([
      WINDOW,
      shown.start,
      shown.shown.length,
      shown.below,
      earlierWords(shown.start),
      earlierWords(150),
    ]).toEqual([
      200,
      300,
      200,
      false,
      "show 200 earlier · 300 above",
      "show 150 earlier · 150 above",
    ]);
  });

  test("starts at the last compaction or start over, which it shows first", () => {
    const shown = shownOf(
      rowsOf(500, { 420: COMPACTED, 100: { kind: "startedOver" } }),
      NOTHING_REVEALED,
      false,
    );
    expect([shown.boundary, shown.start, shown.shown[0]?.row.kind]).toEqual([
      420,
      420,
      "compacted",
    ]);
    expect(
      shownOf(
        rowsOf(500, { 380: { kind: "startedOver" } }),
        NOTHING_REVEALED,
        false,
      ).start,
    ).toBe(380);
  });

  test("each press shows 200 earlier, counted for the boundary it was pressed under and forgotten when a new boundary comes", () => {
    const rows = rowsOf(800);
    const once = revealedMore(NOTHING_REVEALED, null, WINDOW);
    expect([
      shownOf(rows, once, false).start,
      shownOf(rows, revealedMore(once, null, WINDOW), false).start,
    ]).toEqual([400, 200]);
    const compacted = rowsOf(800, { 700: COMPACTED });
    expect(shownOf(compacted, once, false).start).toBe(700);
  });

  test("reading revealed rows holds 400 at most; below them the newer loaded rows wait, and following the newest shows the last 400", () => {
    const rows = rowsOf(1000);
    const deep = revealedMore(NOTHING_REVEALED, null, 3 * WINDOW);
    expect([
      shownOf(rows, deep, false).start,
      shownOf(rows, deep, false).shown.length,
      shownOf(rows, deep, false).below,
    ]).toEqual([200, 400, true]);
    expect([
      shownOf(rows, deep, true).start,
      shownOf(rows, deep, true).below,
    ]).toEqual([600, false]);
    expect(revealedMore(deep, null, -WINDOW)).toEqual({
      boundary: null,
      count: 2 * WINDOW,
    });
  });
});
