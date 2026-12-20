import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Stack draws each child in order", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Text("First"), Text("Second")])',
  );
  expect(
    view.getAllByText(/First|Second/).map((each) => each.textContent),
  ).toEqual(["First", "Second"]);
});

test("an empty Stack says so, and so does one whose every child was refused", () => {
  expect(
    drawnFrom('root = Stack("stack", [])').getByText("Nothing here."),
  ).toBeTruthy();
  cleanup();
  expect(
    drawnFrom(
      'root = Stack("row", [Text(""), Badge("Late", "red")])',
    ).getByText("Nothing here."),
  ).toBeTruthy();
});

test("a Stack with one child left after the refused ones draws that child alone", () => {
  const view = drawnFrom('root = Stack("row", [Text(""), Text("Kept")])');
  expect(view.getByText("Kept")).toBeTruthy();
  expect(view.queryByText("Nothing here.")).toBeNull();
});
