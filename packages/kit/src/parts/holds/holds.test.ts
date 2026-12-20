import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Holds is named by its words and holds nothing", () => {
  expect(said(inStack('Holds("Held here")'))).toEqual([]);
  expect(said(inStack('Holds("")')).length).toBe(1);
});
