import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Sidebar is named and holds any part, a Bar for its foot among them", () => {
  expect(
    said(
      inStack(
        'Sidebar("Gardens", [Title("Tend"), Gardens("Gardens"), Bar("foot", [Open("Settings", "settings", "settings")])])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('Sidebar("", [])')).length).toBe(1);
});
