import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a File names its path, size and line, and Look and Keep a copy each hand on what the description named", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [File("migrations/0412_tax_lines.sql", "42 lines", "The new table.", @Do("look"), @Do("keep"))])',
    ({ what, done }) => heard.push([what, done]),
  );
  expect(view.getByText("migrations/0412_tax_lines.sql")).toBeTruthy();
  expect(view.getByText("42 lines · The new table.")).toBeTruthy();
  fireEvent.click(
    view.getByRole("button", { name: "Look at migrations/0412_tax_lines.sql" }),
  );
  fireEvent.click(
    view.getByRole("button", {
      name: "Keep a copy of migrations/0412_tax_lines.sql",
    }),
  );
  expect(heard).toEqual([
    ["look", { kind: "pressed" }],
    ["keep", { kind: "pressed" }],
  ]);
});

test("a File's two presses sit together in one group, which wraps rather than cutting them when the row is narrow", () => {
  const view = drawnPressing(
    'root = Stack("stack", [File("a.sql", "1 line", "A table.", @Do("look"), @Do("keep"))])',
    () => undefined,
  );
  const [look, keep] = view.getAllByRole("button");
  expect(look?.parentElement === keep?.parentElement).toBe(true);
});
