import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("an Out is named by its word and holds nothing", () => {
  expect(said(inStack('Out("Out")'))).toEqual([]);
  expect(said(inStack('Out("")')).length).toBe(1);
});
