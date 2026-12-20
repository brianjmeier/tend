import { expect, test } from "bun:test";

import { briefNames } from "./work";

test("a brief names a call in code style, or as a whole word when the call is not one plain lowercase word", () => {
  expect(briefNames("Write it down with `notes.add`.", "notes.add")).toBe(true);
  expect(briefNames("Then call hours.now.", "hours.now")).toBe(true);
  expect(briefNames("Then call hours.nowhere.", "hours.now")).toBe(false);
  expect(briefNames("Please push when ready.", "push")).toBe(false);
  expect(briefNames("Please `push` when ready.", "push")).toBe(true);
});
