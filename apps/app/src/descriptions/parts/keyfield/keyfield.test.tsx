import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done, Pressed } from "../../description";
import {
  drawnPressing,
  redrawnPressing,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a KeyField shows its keys, and Change hands on the next keys pressed", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [KeyField("Jump", "⌘K", @Do("jump"))])',
    onDo,
  );
  expect(view.getByText("⌘K")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Change Jump" }));
  const listening = view.getByRole("button", {
    name: "Press the keys for Jump",
  });
  fireEvent.keyDown(listening, { key: "Meta", metaKey: true });
  fireEvent.keyDown(listening, { key: "j", metaKey: true, shiftKey: true });
  expect(heard).toEqual([["jump", { kind: "set", value: "⌘⇧J" }]]);
  expect(view.getByText("⌘⇧J")).toBeTruthy();
});

test("a KeyField that stops listening without keys keeps the ones it had", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [KeyField("Step out", "Esc", @Do("out"))])',
    onDo,
  );
  fireEvent.click(view.getByRole("button", { name: "Change Step out" }));
  fireEvent.blur(
    view.getByRole("button", { name: "Press the keys for Step out" }),
  );
  expect(heard).toEqual([]);
  expect(view.getByText("Esc")).toBeTruthy();
});

test("a KeyField listening for keys stops when its place holds another field, and the next keys set nothing", () => {
  const { heard, onDo } = told();
  const view = redrawnPressing(
    'root = Stack("stack", [KeyField("Open the palette", "⌘K", @Do("Open the palette on these keys."))])',
    onDo,
  );
  fireEvent.click(
    view.getByRole("button", { name: "Change Open the palette" }),
  );
  view.redraw(
    'root = Stack("stack", [KeyField("Close the tab", "⌘W", @Do("Close the tab on these keys."))])',
  );
  expect(
    view.queryByRole("button", { name: /^Press the keys for / }),
  ).toBeNull();
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "j",
    metaKey: true,
  });
  expect([heard, view.getByText("⌘W").textContent]).toEqual([[], "⌘W"]);
});
