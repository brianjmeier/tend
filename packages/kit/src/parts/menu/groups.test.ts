import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Menu holds presses, checked items, notes and groups of them", () => {
  expect(
    said(
      inStack(
        'Menu("Boards", @Do("close"), [MenuGroup("Reviewer", [MenuCheck("Reviews", "list", true, @Do("reviews")), MenuNote("Inbox is kept on the devbox.")]), Press("Add a board", "plus", @Do("add"))])',
      ),
    ),
  ).toEqual([]);
});

test("a Menu holds no group inside a group, and nothing but its own parts", () => {
  expect(
    said(inStack('Menu("Boards", @Do("close"), [Text("Reviews")])')),
  ).toEqual([
    "In root, Menu holds only Press, MenuCheck, MenuNote, MenuGroup, so the Text put in it is left out",
  ]);
  expect(
    said(
      inStack(
        'Menu("Boards", @Do("close"), [MenuGroup("Reviewer", [MenuGroup("Inner", [])])])',
      ),
    ),
  ).toEqual([
    "In root, MenuGroup holds only Press, MenuCheck, MenuNote, so the MenuGroup put in it is left out",
  ]);
});

test("a MenuCheck is on or off, and a MenuNote and a MenuGroup have words", () => {
  expect(
    said(
      inStack(
        'Menu("Boards", @Do("close"), [MenuCheck("Reviews", "list", "yes", @Do("reviews"))])',
      ),
    ),
  ).toEqual([expect.stringMatching(/^In root, MenuCheck /)]);
  expect(said(inStack('Menu("Boards", @Do("close"), [MenuNote("")])'))).toEqual(
    [
      'In root, MenuNote "words": Too small: expected string to have >=1 characters',
    ],
  );
  expect(
    said(inStack('Menu("Boards", @Do("close"), [MenuGroup("", [])])')),
  ).toEqual([
    'In root, MenuGroup "name": Too small: expected string to have >=1 characters',
  ]);
});
