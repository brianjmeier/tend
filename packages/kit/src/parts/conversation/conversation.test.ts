import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Conversation is named and holds any part as the board beside it", () => {
  expect(
    said(inStack('Conversation("Talk", [Page("canvas"), Regions()])')),
  ).toEqual([]);
  expect(said(inStack('Conversation("", [Regions()])')).length).toBe(1);
});
