import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Plots is named, starts as cards or rows, and holds nothing", () => {
  expect([
    said(inStack('Plots("Growing here", "cards")')),
    said(inStack('Plots("Growing here", "rows")')),
  ]).toEqual([[], []]);
  expect(said(inStack('Plots("Growing here", "grid")')).length).toBe(1);
  expect(said(inStack('Plots("", "cards")')).length).toBe(1);
});
