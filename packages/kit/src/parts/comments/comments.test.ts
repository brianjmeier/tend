import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a board chooses the side of its comments pane", () => {
  for (const side of ["left", "right"]) {
    expect(
      said(inStack(`Conversation("Talk", [Regions(), Comments("${side}")])`)),
    ).toEqual([]);
  }
  expect(
    said(inStack('Conversation("Talk", [Comments("float")])')).length,
  ).toBeGreaterThan(0);
});
