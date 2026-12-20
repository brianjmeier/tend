import { expect, test } from "bun:test";

import { said } from "../../said";
import { Steps } from "./steps";
import { inStack } from "../../test-support/stack";

test("a Steps takes nothing and holds nothing", () => {
  expect(said(inStack("Steps()"))).toEqual([]);
});

test("a Steps' words name no key by hand, so they cannot drift from the keys the app reads", () => {
  expect(Steps.description).not.toMatch(/[⌘⌥⇧]/);
});
