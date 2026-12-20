import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import {
  drawnFrom,
  drawnPressing,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Banner says what happened and why, and its presses answer it", () => {
  const pressed: string[] = [];
  const view = drawnPressing(
    'root = Stack("stack", [Banner("An update is ready", "Nothing running gets interrupted.", "update", [Press("Restart to update", "retry", @Do("restart"))])])',
    ({ what }) => pressed.push(what),
  );
  expect(view.getByText("An update is ready")).toBeTruthy();
  expect(
    view.getByText("Nothing running gets interrupted.", { exact: false }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Restart to update" }));
  expect(pressed).toEqual(["restart"]);
});

test("a Banner with no press shows none", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Banner("old-mini is out of reach", "Nothing was running there.", "reach", [])])',
  );
  expect(view.getByText("old-mini is out of reach")).toBeTruthy();
  expect(view.queryAllByRole("button")).toEqual([]);
});

test("a Banner leaves out what is not a press and says so", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Banner("Thistle refused a command", "It would have deleted a folder.", "refused", [Text("Undo")])])',
  );
  expect(view.queryByText("Undo")).toBeNull();
  expect(problemsOf(view)).toEqual([
    "In root, Banner holds only Press, so the Text put in it is left out",
  ]);
});
