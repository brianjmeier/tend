import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Tie says why and names the garden it points at", () => {
  expect(said(inStack('Tie("waits for it to land", "t-reed")'))).toEqual([]);
  expect(said(inStack('Tie("", "t-reed")')).length).toBe(1);
  expect(said(inStack('Tie("waits for it to land", "")')).length).toBe(1);
});
