import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Theme takes nothing and holds nothing", () => {
  expect(said(inStack("Theme()"))).toEqual([]);
});
