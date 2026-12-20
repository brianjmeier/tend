import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a KeyField names its keys", () => {
  expect(said(inStack('KeyField("Jump", "⌘K", @Do("jump"))'))).toEqual([]);
  expect(said(inStack('KeyField("Jump", "", @Do("jump"))'))).toEqual([
    expect.stringMatching(/^In root, KeyField /),
  ]);
});
