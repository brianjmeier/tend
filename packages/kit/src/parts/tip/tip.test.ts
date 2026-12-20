import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Tip names a glyph the kit has", () => {
  expect(said(inStack('Tip("Billing rewrite", "sprout")'))).toEqual([]);
  expect(said(inStack('Tip("Billing rewrite", "leaf")'))).toEqual([]);
  expect(said(inStack('Tip("Billing rewrite", "tulip")'))).toEqual([
    expect.stringMatching(/^In root, Tip /),
  ]);
  expect(said(inStack('Tip("", "leaf")'))).toEqual([
    expect.stringMatching(/^In root, Tip /),
  ]);
});
