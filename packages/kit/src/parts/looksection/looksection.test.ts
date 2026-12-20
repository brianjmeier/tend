import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw LookSection, which takes nothing", () => {
  expect(said(inStack("LookSection()"))).toEqual([]);
  expect(said(inStack('LookSection("Secrets")')).length).toBe(1);
});
