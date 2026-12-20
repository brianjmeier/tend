import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw SignInsSection, which takes nothing", () => {
  expect(said(inStack("SignInsSection()"))).toEqual([]);
  expect(said(inStack('SignInsSection("Secrets")')).length).toBe(1);
});
