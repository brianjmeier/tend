import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Garden names the garden it opens by its Tendy, in a row beside words", () => {
  expect(
    said(inStack('Stack("row", [Text("This PR is on"), Garden("t-reed")])')),
  ).toEqual([]);
  expect(said(inStack('Garden("")')).length).toBe(1);
});
