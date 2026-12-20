import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Running is named by its words and holds nothing", () => {
  expect(said(inStack('Running("Always running")'))).toEqual([]);
  expect(said(inStack('Running("")')).length).toBe(1);
});
