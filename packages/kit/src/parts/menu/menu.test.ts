import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Menu holds the presses to pick from", () => {
  expect(
    said(
      inStack(
        'Menu("Program", @Do("close"), [Press("Claude Code", "terminal", @Do("claude code")), Press("Pi", "terminal", @Do("pi"))])',
      ),
    ),
  ).toEqual([]);
});

test("a Menu holds only Press, and has a name", () => {
  expect(
    said(inStack('Menu("Program", @Do("close"), [Text("Claude Code")])')),
  ).toEqual([
    "In root, Menu holds only Press, MenuCheck, MenuNote, MenuGroup, so the Text put in it is left out",
  ]);
  expect(
    said(
      inStack('Menu("", @Do("close"), [Press("Pi", "terminal", @Do("pi"))])'),
    ),
  ).toEqual([
    'In root, Menu "name": Too small: expected string to have >=1 characters',
  ]);
});
