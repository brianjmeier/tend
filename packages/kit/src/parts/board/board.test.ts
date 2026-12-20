import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Board } from "./board";

test("a Board holds only Columns, and says so for anything else put in it", () => {
  expect(
    said(
      inStack(
        'Board("Work", [Column("Doing", [], "plain"), Card([Text("Loose")])])',
      ),
    ),
  ).toEqual([
    "In root, Board holds only Column, so the Card put in it is left out",
  ]);
});

test("in the Board sample every card's Badge names its kind in the plain tone, so a kind looks the same in every column and the column carries the state", () => {
  const badges = [
    ...Board.sample.text.matchAll(/Badge\("([^"]*)", "([^"]*)"\)/g),
  ].map(([, words, tone]) => [words, tone]);
  expect([
    badges.length > 0,
    badges.filter(
      ([words, tone]) =>
        !["Feature", "Fix"].includes(words!) || tone !== "plain",
    ),
  ]).toEqual([true, []]);
});
