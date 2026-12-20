import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("outside a Menu, a MenuGroup is a section under its heading, a MenuCheck flips, and a MenuNote is a line", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [MenuGroup("Shown here", [MenuCheck("Reviews", "list", true, @Do("Show the Reviews board, or put it away.")), MenuNote("Boards a role carries are shown everywhere.")])])',
    ({ what, done }) => heard.push([what, done]),
  );
  const group = view.getByRole("region", { name: "Shown here" });
  expect(group.textContent).toContain(
    "Boards a role carries are shown everywhere.",
  );
  fireEvent.click(view.getByRole("switch", { name: "Reviews" }));
  expect(heard).toEqual([
    ["Show the Reviews board, or put it away.", { kind: "set", value: false }],
  ]);
});
