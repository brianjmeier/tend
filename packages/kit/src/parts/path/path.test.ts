import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Path is named and holds nothing", () => {
  expect(said(inStack('Path("Where you are")'))).toEqual([]);
  expect(said(inStack('Path("")')).length).toBe(1);
});
