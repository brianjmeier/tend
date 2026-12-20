import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Asks reaches the garden's own questions or every one inside it, and holds nothing", () => {
  expect([
    said(inStack('Asks("own")')),
    said(inStack('Asks("inside")')),
  ]).toEqual([[], []]);
  expect(said(inStack('Asks("all")')).length).toBe(1);
});
