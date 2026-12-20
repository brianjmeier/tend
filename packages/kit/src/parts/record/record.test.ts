import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Record says what happened and when, with its references or none", () => {
  expect(
    said(
      inStack(
        'Record("Currency rounding audit landed on main", "10:42", ["#479"])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('Record("Started watching", "19:00", [])'))).toEqual([]);
  expect(said(inStack('Record("Started watching", "", [])'))).toEqual([
    expect.stringMatching(/^In root, Record /),
  ]);
});
