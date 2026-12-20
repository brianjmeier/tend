import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Reading has a name, a value and a note, with where it has been or nothing", () => {
  expect(
    said(
      inStack(
        'Reading("Payment queue", "12 waiting", "Drains in under a minute", [2, 4, 3, 6])',
      ),
    ),
  ).toEqual([]);
  expect(
    said(inStack('Reading("Builders working", "24", "Six per batch", [])')),
  ).toEqual([]);
  expect(said(inStack('Reading("", "24", "Six per batch", [])'))).toEqual([
    expect.stringMatching(/^In root, Reading /),
  ]);
});
