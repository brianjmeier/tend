import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Answered reaches the garden's own answered questions or every one inside it, and holds nothing", () => {
  expect([
    said(inStack('Answered("own")')),
    said(inStack('Answered("inside")')),
  ]).toEqual([[], []]);
  expect(said(inStack('Answered("all")')).length).toBe(1);
});
