import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw PhoneSection, which takes nothing", () => {
  expect(said(inStack("PhoneSection()"))).toEqual([]);
  expect(said(inStack('PhoneSection("Secrets")')).length).toBe(1);
});
