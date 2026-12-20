import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Comment is pinned inside its Sketch, in percent", () => {
  expect(
    said(inStack('Comment("The box", 0, 100, [["You", "Here?"]], @Do("box"))')),
  ).toEqual([]);
  expect(said(inStack('Comment("The box", 120, 50, [], @Do("box"))'))).toEqual([
    expect.stringMatching(/^In root, Comment /),
  ]);
});
