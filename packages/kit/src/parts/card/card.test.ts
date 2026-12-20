import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Card holds any part, a Board too", () => {
  expect(
    said(
      inStack(
        'Card([Title("Inside"), Board("Work", [Column("Doing", [], "plain")])])',
      ),
    ),
  ).toEqual([]);
});
