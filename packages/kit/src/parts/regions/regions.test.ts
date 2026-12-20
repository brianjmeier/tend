import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Regions takes nothing and holds nothing", () => {
  expect(said(inStack("Regions()"))).toEqual([]);
  expect(said(inStack('Regions("canvas")')).length).toBeGreaterThan(0);
});
