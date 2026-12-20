import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw UpdatesSection, which takes nothing", () => {
  expect(said(inStack("UpdatesSection()"))).toEqual([]);
  expect(said(inStack('UpdatesSection("Secrets")')).length).toBe(1);
});
