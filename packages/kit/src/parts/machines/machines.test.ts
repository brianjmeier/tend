import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Machines are shown as a line or as a list, and nothing else", () => {
  expect(said(inStack('Machines("line")', 'Machines("list")'))).toEqual([]);
  expect(said(inStack('Machines("grid")')).length).toBe(1);
});
