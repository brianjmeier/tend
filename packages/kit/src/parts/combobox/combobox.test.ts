import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Combobox holds the presses to pick from", () => {
  expect(
    said(
      inStack(
        'Combobox("Program", @Do("close"), [Press("Claude Code", "terminal", @Do("claude code")), Press("Pi", "terminal", @Do("pi"))])',
      ),
    ),
  ).toEqual([]);
});

test("a Combobox holds only Press, and has a name", () => {
  expect(
    said(inStack('Combobox("Program", @Do("close"), [Text("Claude Code")])')),
  ).toEqual([
    "In root, Combobox holds only Press, so the Text put in it is left out",
  ]);
  expect(
    said(
      inStack(
        'Combobox("", @Do("close"), [Press("Pi", "terminal", @Do("pi"))])',
      ),
    ),
  ).toEqual([
    'In root, Combobox "name": Too small: expected string to have >=1 characters',
  ]);
});
