import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import type { Done, Pressed } from "../../description";
import {
  drawnFrom,
  drawnPressing,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a Choice shows every option with the chosen one checked, and choosing another hands it on", () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [Choice("Theme", "Light", ["Match the system", "Light", "Dark"], @Do("theme"))])',
    onDo,
  );
  const group = view.getByRole("radiogroup", { name: "Theme" });
  expect(
    within(group)
      .getAllByRole("radio")
      .map((radio) => [radio.textContent, radio.getAttribute("aria-checked")]),
  ).toEqual([
    ["Match the system", "false"],
    ["Light", "true"],
    ["Dark", "false"],
  ]);
  fireEvent.click(view.getByRole("radio", { name: "Dark" }));
  expect(heard).toEqual([["theme", { kind: "set", value: "Dark" }]]);
});

test("a Choice sits on the same track as Tabs, with the chosen option raised the same way", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Choice("Theme", "Light", ["Light", "Dark"], @Do("theme")), Tabs("Views", [Tab("One", [Text("a")]), Tab("Two", [Text("b")])])])',
  );
  const [track, tabs] = [
    view.getByRole("radiogroup", { name: "Theme" }),
    view.getByRole("tablist", { name: "Views" }),
  ];
  const [option, tab] = [
    view.getByRole("radio", { name: "Light" }),
    view.getByRole("tab", { name: "One" }),
  ];
  const raised = (name: string) =>
    name
      .split(" ")
      .filter((one) => one.startsWith("data-"))
      .map((one) => one.replace(/^data-[a-z]+:/, ""));
  expect([track.className, raised(option.className)]).toEqual([
    tabs.className,
    raised(tab.className),
  ]);
});
