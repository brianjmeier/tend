import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import {
  drawnFrom,
  drawnPressing,
  redrawnPressing,
} from "../../../../test-support/descriptions/seen";
import {
  boxHeightPx,
  DESKTOP_LIGHT,
  NARROW_LIGHT,
  PHONE_LIGHT,
  visibleTextIn,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const JUMP =
  'root = Stack("stack", [Combobox("Jump to a garden", @Do("close"), [Press("Home", "home", @Do("home")), Press("Billing rewrite", "sprout", @Do("billing")), Press("Settings", "settings", @Do("settings"))])])';

const options = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("option").map((option) => option.textContent ?? "");

test("a Combobox takes focus into its box and lists every press, none of them picked", () => {
  const view = drawnFrom(JUMP);
  const box = view.getByRole("combobox", { name: "Jump to a garden" });
  expect(document.activeElement).toBe(box);
  expect(options(view)).toEqual(["Home", "Billing rewrite", "Settings"]);
  expect(
    view
      .getAllByRole("option")
      .filter((option) => option.getAttribute("aria-selected") === "true"),
  ).toEqual([]);
  expect(box.hasAttribute("aria-activedescendant")).toBe(false);
});

test("Enter presses nothing until the person moves to a row, then presses only that row", () => {
  const pressed: string[] = [];
  const view = drawnPressing(JUMP, ({ what }) => pressed.push(what));
  const box = view.getByRole("combobox");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(pressed).toEqual([]);
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Billing rewrite",
  );
  fireEvent.keyDown(box, { key: "Enter" });
  expect(pressed).toEqual(["billing"]);
});

test("typing narrows the list and forgets where the person had moved to", () => {
  const pressed: string[] = [];
  const view = drawnPressing(JUMP, ({ what }) => pressed.push(what));
  const box = view.getByRole("combobox");
  fireEvent.keyDown(box, { key: "ArrowUp" });
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Settings",
  );
  fireEvent.change(box, { target: { value: "bill" } });
  expect(options(view)).toEqual(["Billing rewrite"]);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(pressed).toEqual([]);
  fireEvent.change(box, { target: { value: "zzz" } });
  expect(options(view)).toEqual([]);
  expect(view.getByText("Nothing by that name.")).toBeTruthy();
});

test("pressing a row reports it; Esc and pressing the dimmed page report closing", () => {
  const pressed: string[] = [];
  const view = drawnPressing(JUMP, ({ what }) => pressed.push(what));
  fireEvent.click(view.getByRole("option", { name: "Settings" }));
  fireEvent.keyDown(view.getByRole("combobox"), { key: "Escape" });
  fireEvent.click(view.getByRole("dialog").closest("[data-dimmed]")!);
  expect(pressed).toEqual(["settings", "close", "close"]);
});

test("each row of a Combobox is described by the whole sentence its Tendy is told", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Combobox("Jump", @Do("Close the jump box."), [Press("Billing rewrite", "sprout", @Do("Open the Billing rewrite garden."))])])',
  );
  expect(
    view.getByRole("option", {
      name: "Billing rewrite",
      description: "Open the Billing rewrite garden.",
    }),
  ).toBeTruthy();
});

test("the row the person moved to is forgotten when the Tendy replaces the presses, so Enter presses nothing they did not see", () => {
  const pressed: string[] = [];
  const rows = (first: string, sentence: string) =>
    `root = Stack("stack", [Combobox("Run something", @Do("close"), [Press("${first}", "play", @Do("${sentence}")), Press("Settings", "settings", @Do("settings"))])])`;
  const view = redrawnPressing(
    rows("Run migration", "Run the migration now."),
    ({ what }) => pressed.push(what),
  );
  fireEvent.keyDown(view.getByRole("combobox"), { key: "ArrowDown" });
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Run migration",
  );
  view.redraw(rows("Run migration", "Run the migration now."));
  expect(view.getByRole("option", { selected: true }).textContent).toBe(
    "Run migration",
  );
  view.redraw(rows("Roll back migration", "Roll the migration back now."));
  expect(view.queryByRole("option", { selected: true })).toBeNull();
  fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" });
  expect(pressed).toEqual([]);
});

test("each Combobox option is at least 40px tall on touch while keeping its 36px height on desktop", () => {
  const view = drawnFrom(JUMP);
  const options = view.getAllByRole("option");
  expect(options.map((option) => boxHeightPx(option, DESKTOP_LIGHT))).toEqual([
    36, 36, 36,
  ]);
  expect(
    options.every((option) => boxHeightPx(option, PHONE_LIGHT) >= 40),
  ).toBe(true);
});

test("a narrow Combobox shows a shorter whole-phrase hint and its input grows to at least 40px on touch", () => {
  const long =
    'root = Stack("stack", [Combobox("Jump to a garden, or do something", @Do("close"), [Press("Home", "home", @Do("home"))])])';
  const view = drawnFrom(long);
  const box = view.getByRole("combobox", {
    name: "Jump to a garden, or do something",
  });
  const field = box.parentElement!;
  expect(visibleTextIn(field, DESKTOP_LIGHT)).toBe(
    "Jump to a garden, or do something",
  );
  expect(visibleTextIn(field, NARROW_LIGHT)).toBe("Jump to a garden");
  expect([
    boxHeightPx(box, DESKTOP_LIGHT),
    boxHeightPx(box, PHONE_LIGHT) >= 40,
  ]).toEqual([0, true]);
  fireEvent.change(box, { target: { value: "ho" } });
  expect(visibleTextIn(field, NARROW_LIGHT)).toBe("");
});
