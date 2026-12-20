import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a LongText is many lines to set under its name, as words or as JSON", () => {
  expect(
    said(
      inStack(
        'LongText("Checkout recipe", "git worktree add ../shop", false, @Do("recipe"))',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('LongText("Rules", "", true, @Do("rules"))'))).toEqual(
    [],
  );
  expect(said(inStack('LongText("Rules", "", "json", @Do("rules"))'))).toEqual([
    expect.stringMatching(/^In root, LongText /),
  ]);
});
