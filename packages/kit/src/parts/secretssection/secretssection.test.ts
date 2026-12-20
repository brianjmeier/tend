import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw SecretsSection, which takes nothing", () => {
  expect(said(inStack("SecretsSection()"))).toEqual([]);
  expect(said(inStack('SecretsSection("Secrets")')).length).toBe(1);
});
