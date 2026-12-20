import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Region is named by a region and holds nothing", () => {
  expect(said(inStack('Region("asks")'))).toEqual([]);
  expect(said(inStack('Region("")')).length).toBe(1);
});
