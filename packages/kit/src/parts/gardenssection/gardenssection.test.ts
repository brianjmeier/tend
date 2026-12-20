import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw GardensSection, which takes nothing", () => {
  expect(said(inStack("GardensSection()"))).toEqual([]);
  expect(said(inStack('GardensSection("Secrets")')).length).toBe(1);
});
