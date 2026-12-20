import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Bar sits at the top or the foot and holds any part", () => {
  expect(
    said(
      inStack(
        'Bar("top", [Path("Where you are"), Jump("Jump")])',
        'Bar("foot", [Text("Below")])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('Bar("side", [])')).length).toBe(1);
});
