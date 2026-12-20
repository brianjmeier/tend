import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Jump is named by its word and holds nothing", () => {
  expect(said(inStack('Jump("Jump")'))).toEqual([]);
  expect(said(inStack('Jump("")')).length).toBe(1);
});
