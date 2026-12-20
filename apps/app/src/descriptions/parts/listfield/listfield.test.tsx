import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { frame, openMenu } from "../../../../test-support/dom";
import type { Done, Pressed } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";
import {
  boxHeightPx,
  boxWidthPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
  type DrawnEnv,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const told = (): {
  readonly heard: [string, Done][];
  readonly onDo: (pressed: Pressed) => void;
} => {
  const heard: [string, Done][] = [];
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) };
};

test("a ListField shows each one in it, takes one out when it is pressed, and adds one of the rest from its menu", async () => {
  const { heard, onDo } = told();
  const view = drawnPressing(
    'root = Stack("stack", [ListField("Programs", ["Claude Code", "Pi"], ["Claude Code", "Pi", "Codex"], @Do("programs"))])',
    onDo,
  );
  fireEvent.click(view.getByRole("button", { name: "Take out Pi" }));
  const add = view.getByRole("button", { name: "Add to Programs" });
  await act(async () => {
    openMenu(add);
    await frame();
  });
  const menu = within(view.getByRole("menu", { name: "Programs" }));
  expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(
    ["Pi", "Codex"],
  );
  fireEvent.click(menu.getByRole("menuitem", { name: "Codex" }));
  expect(heard).toEqual([
    ["programs", { kind: "set", value: ["Claude Code"] }],
    ["programs", { kind: "set", value: ["Claude Code", "Codex"] }],
  ]);
});

test("each ListField chip grows to at least 40px on touch while keeping its 24px desktop height", () => {
  const view = drawnPressing(
    'root = Stack("stack", [ListField("Programs", ["Claude Code", "Pi"], ["Claude Code", "Pi", "Codex"], @Do("programs"))])',
    () => {},
  );
  const chips = [
    view.getByRole("button", { name: "Take out Claude Code" }),
    view.getByRole("button", { name: "Take out Pi" }),
  ];
  expect(chips.map((chip) => boxHeightPx(chip, DESKTOP_LIGHT))).toEqual([
    24, 24,
  ]);
  expect(
    chips.every(
      (chip) =>
        boxHeightPx(chip, PHONE_LIGHT) >= 40 &&
        boxWidthPx(chip, PHONE_LIGHT) >= 40,
    ),
  ).toBe(true);
});

test("a narrow ListField wraps label above controls whole and balances its label when wrapping", () => {
  const pane: DrawnEnv = {
    appearance: "light",
    touch: false,
    containerWidth: 448,
  };
  const view = drawnPressing(
    'root = Stack("stack", [ListField("Programs Tendies may run on", ["Claude Code", "Pi"], ["Claude Code", "Pi", "Codex"], @Do("programs"))])',
    () => {},
  );
  const label = view.getByText("Programs Tendies may run on");
  const row = label.parentElement!;
  const rowStyle = computedStyleOf(row, pane);
  const labelStyle = computedStyleOf(label, pane);
  expect([rowStyle.get("flex-wrap"), labelStyle.get("text-wrap")]).toEqual([
    "wrap",
    "balance",
  ]);
});
