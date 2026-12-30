import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Risks pairs each risk with what prevents it, or says it is open or the person's", () => {
  expect(
    said(
      inStack(
        'Risks([["It could fall", "Two nails hold it", "prevented"], ["It could fade", "", "open"], ["Old songs go", "", "yours"]])',
      ),
    ),
  ).toEqual([]);
});

test.each([
  ["no risk at all", "[]", "at least one risk"],
  ["a risk without words", '[["", "", "open"]]', "says no risk"],
  [
    "a prevention nobody names",
    '[["It could fall", "", "prevented"]]',
    "does not say how",
  ],
  [
    "a prevention of an open risk",
    '[["It could fall", "Two nails", "open"]]',
    "names a prevention",
  ],
  [
    "a state of its own",
    '[["It could fall", "Two nails", "fine"]]',
    'with \\"open\\" where nothing prevents it',
  ],
  ["a risk alone", '["It could fall"]', "is written"],
])("%s is refused", (_name, rows, words) => {
  expect(said(inStack(`Risks(${rows})`)).join("\n")).toContain(
    words.replaceAll('\\"', '"'),
  );
});
