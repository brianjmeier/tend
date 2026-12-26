import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Talks is named by its word and holds nothing", () => {
  expect(said(inStack('Talks("Conversations")'))).toEqual([]);
  expect(said(inStack('Talks("")')).length).toBe(1);
});
