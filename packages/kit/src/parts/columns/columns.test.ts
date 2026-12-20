import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Columns is named by a region and holds nothing", () => {
  expect(said(inStack('Columns("work")'))).toEqual([]);
  expect(said(inStack('Columns("")')).length).toBe(1);
});
