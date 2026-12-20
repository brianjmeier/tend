import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("GardenSettings shows what a garden sets here or all of it, and nothing else", () => {
  expect(
    said(
      inStack(
        'GardenSettings("home", "all")',
        'GardenSettings("t-moss", "set here")',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('GardenSettings("home", "differs")')).length).toBe(1);
});
