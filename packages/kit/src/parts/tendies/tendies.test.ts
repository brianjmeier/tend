import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Tendies is named and holds nothing", () => {
  expect(said(inStack('Tendies("Working here")'))).toEqual([]);
  expect(said(inStack('Tendies("")')).length).toBe(1);
});
