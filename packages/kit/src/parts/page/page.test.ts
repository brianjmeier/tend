import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Page is named by a region and holds nothing", () => {
  expect(said(inStack('Page("canvas")'))).toEqual([]);
  expect(said(inStack('Page("")')).length).toBe(1);
});
