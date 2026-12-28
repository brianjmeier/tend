import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("GardenColumns is named by a region and holds nothing", () => {
  expect(said(inStack('GardenColumns("work")'))).toEqual([]);
  expect(said(inStack('GardenColumns("")')).length).toBe(1);
});
