import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Busy says what it is waiting on, with up to three lines still to come", () => {
  expect(said(inStack('Busy("Reading 340 services", 3)'))).toEqual([]);
  expect(said(inStack('Busy("Reading 340 services", 0)'))).toEqual([]);
  expect(said(inStack('Busy("Reading 340 services", 4)'))).toEqual([
    expect.stringMatching(/^In root, Busy /),
  ]);
  expect(said(inStack('Busy("", 1)'))).toEqual([
    expect.stringMatching(/^In root, Busy /),
  ]);
});
