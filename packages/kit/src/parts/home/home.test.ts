import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Home is named by its word and holds nothing", () => {
  expect(said(inStack('Home("Home")'))).toEqual([]);
  expect(said(inStack('Home("")')).length).toBe(1);
});
