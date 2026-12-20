import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("More has a word and a glyph, and holds any part", () => {
  expect(
    said(
      inStack(
        'More("Details", "list", [Holds("Held here"), Listed("databases")])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('More("", "list", [Holds("Held here")])')).length).toBe(
    1,
  );
  expect(
    said(inStack('More("Details", "nowhere", [Holds("Held here")])')).length,
  ).toBe(1);
});
