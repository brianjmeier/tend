import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Says is one sentence, and says something", () => {
  expect(said(inStack('Says("Two gardens growing.")'))).toEqual([]);
  expect(said(inStack('Says("")')).length).toBe(1);
});
