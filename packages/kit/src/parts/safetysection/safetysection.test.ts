import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw SafetySection, which takes nothing", () => {
  expect(said(inStack("SafetySection()"))).toEqual([]);
  expect(said(inStack('SafetySection("Rules")')).length).toBe(1);
});
