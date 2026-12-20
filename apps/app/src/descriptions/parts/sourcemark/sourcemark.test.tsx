import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import {
  drawnFrom,
  drawnPressing,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a SourceMark says where the value comes from, and its press sends it back with the whole sentence as its description", () => {
  const pressed: string[] = [];
  const view = drawnPressing(
    'root = Stack("stack", [SourceMark("Set here", [Press("Use the default", "undo", @Do("Use the default for the theme again."))])])',
    ({ what }) => pressed.push(what),
  );
  expect(
    view
      .getByText("Set here")
      .closest("[data-source-mark]")
      ?.getAttribute("data-tone"),
  ).toBe("accent");
  const back = view.getByRole("button", {
    name: "Use the default",
    description: "Use the default for the theme again.",
  });
  fireEvent.click(back);
  expect(pressed).toEqual(["Use the default for the theme again."]);
});

test("a SourceMark with no press only says where the value comes from", () => {
  const view = drawnFrom(
    'root = Stack("stack", [SourceMark("From Home", [])])',
  );
  expect(view.getByText("From Home")).toBeTruthy();
  expect(view.queryByRole("button")).toBeNull();
});

test("a SourceMark is green when its value is set here and plain when it comes from above, as on the settings page", () => {
  const view = drawnFrom(
    'root = Stack("stack", [SourceMark("set here", []), SourceMark("From Home", []), SourceMark("Not set here", [])])',
  );
  const tone = (words: string): string | null | undefined =>
    view
      .getByText(words)
      .closest("[data-source-mark]")
      ?.getAttribute("data-tone");
  expect([tone("set here"), tone("From Home"), tone("Not set here")]).toEqual([
    "accent",
    "plain",
    "plain",
  ]);
});
