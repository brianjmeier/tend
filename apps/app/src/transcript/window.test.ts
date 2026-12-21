import { describe, expect, test } from "bun:test";

import type {
  Row,
  TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { NOTHING_REVEALED, revealAt, shownOf, WINDOW } from "./window";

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
  test("starts with the newest 200 rows", () => {
    const shown = shownOf(rowsOf(500), NOTHING_REVEALED, false);
    expect([WINDOW, shown.start, shown.shown.length, shown.below]).toEqual([
      200,
      300,
      200,
      false,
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

  test("reveals 200 earlier at a time until a new boundary comes", () => {
    const rows = rowsOf(800);
    const once = revealAt(rows, null, 400);
    expect([
      shownOf(rows, once, false).start,
      shownOf(rows, revealAt(rows, null, 200), false).start,
    ]).toEqual([400, 200]);
    const compacted = rowsOf(800, { 700: COMPACTED });
    expect(shownOf(compacted, once, false).start).toBe(700);
  });

  test("reading revealed rows holds 400 at most; below them the newer loaded rows wait, and following the newest shows the last 400", () => {
    const rows = rowsOf(1000);
    const deep = revealAt(rows, null, 200);
    expect([
      shownOf(rows, deep, false).start,
      shownOf(rows, deep, false).shown.length,
      shownOf(rows, deep, false).below,
    ]).toEqual([200, 400, true]);
    expect([
      shownOf(rows, deep, true).start,
      shownOf(rows, deep, true).below,
    ]).toEqual([600, false]);
  });

  test("a compaction discovered in an earlier page keeps the reader at the top", () => {
    const rows = rowsOf(500, { 7: COMPACTED });
    const reading = revealAt(rows.slice(50), null, 0);
    expect(shownOf(rows, reading, false).start).toBe(0);
  });

  test("new replies keep the first row while reading and earlier pages appear immediately at the top", () => {
    const rows = rowsOf(600);
    const reading = revealAt(rows, null, 100);
    expect(shownOf(rowsOf(601), reading, false).shown[0]?.n).toBe(100);
    const atTop = revealAt(rows.slice(50), null, 0);
    expect(shownOf(rows.slice(50), atTop, false).shown[0]?.n).toBe(50);
    expect(shownOf(rows, atTop, false).shown[0]?.n).toBe(0);
  });
});
