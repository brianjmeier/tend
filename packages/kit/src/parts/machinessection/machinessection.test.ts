import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw MachinesSection, which takes nothing", () => {
  expect(said(inStack("MachinesSection()"))).toEqual([]);
  expect(said(inStack('MachinesSection("Secrets")')).length).toBe(1);
});
