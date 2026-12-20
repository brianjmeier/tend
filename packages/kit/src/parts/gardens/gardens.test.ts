import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Gardens is named and holds nothing", () => {
  expect(said(inStack('Gardens("Gardens")'))).toEqual([]);
  expect(said(inStack('Gardens("")')).length).toBe(1);
});
