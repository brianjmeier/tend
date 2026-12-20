import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Meter counts whole steps toward at least one", () => {
  expect(said(inStack('Meter("11 of 12 checks green", 11, 12)'))).toEqual([]);
  expect(said(inStack('Meter("Nothing to count", 0, 0)'))).toEqual([
    expect.stringMatching(/^In root, Meter /),
  ]);
  expect(said(inStack('Meter("Back to front", -1, 12)'))).toEqual([
    expect.stringMatching(/^In root, Meter /),
  ]);
  expect(said(inStack('Meter("Half a check", 1.5, 12)'))).toEqual([
    expect.stringMatching(/^In root, Meter /),
  ]);
});
