import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Plot names its Tendy and holds nothing but Ties", () => {
  expect(
    said(inStack('Plot("t-moss", [Tie("waits for it", "t-reed")])')),
  ).toEqual([]);
  expect(said(inStack('Plot("", [])')).length).toBe(1);
  expect(said(inStack('Plot("t-moss", [Text("Loose")])'))).toEqual([
    "In root, Plot holds only Tie, so the Text put in it is left out",
  ]);
});
